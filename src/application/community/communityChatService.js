import mongoose from "mongoose";

import Community from "../../models/Community.js";
import CommunityMembership from "../../models/CommunityMembership.js";
import CommunityChatMessage from "../../models/CommunityChatMessage.js";
import { getParticipantProfile } from "../chat/ChatService.js";
import { moderateCommunityMessage } from "../chat/communityModerationService.js";
import { ForbiddenError, NotFoundError, ValidationError } from "../../shared/errors/AppError.js";

export async function requireCommunityChatMember(user, communityId) {
  if (!user?.userId || user.role !== "influencer") {
    throw new ForbiddenError("Only community members can access this chat");
  }
  if (typeof communityId !== "string" || !mongoose.isValidObjectId(communityId)) {
    throw new ValidationError("Invalid community id");
  }
  const [community, membership] = await Promise.all([
    Community.exists({ _id: communityId, isActive: true }),
    CommunityMembership.exists({
      communityId, userId: user.userId, isJoined: true, isBanned: { $ne: true },
    }),
  ]);
  if (!community) throw new NotFoundError("Community not found");
  if (!membership) throw new ForbiddenError("Join this community to access its chat");
}

export function mapCommunityMessage(message, viewerId) {
  return {
    id: String(message._id),
    communityId: String(message.communityId),
    senderId: String(message.senderId),
    senderName: message.senderName,
    text: message.text,
    clientMessageId: message.clientMessageId,
    createdAt: new Date(message.createdAt).toISOString(),
    isMine: String(message.senderId) === String(viewerId),
  };
}

export async function listCommunityMessages({ user, communityId, before, after, limit = 50 }) {
  await requireCommunityChatMember(user, communityId);
  if ((before && after) || (before && !mongoose.isValidObjectId(before)) ||
      (after && !mongoose.isValidObjectId(after))) {
    throw new ValidationError("Invalid message cursor");
  }
  const size = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 50));
  const filter = { communityId };
  if (before) filter._id = { $lt: before };
  if (after) filter._id = { $gt: after };
  const rows = await CommunityChatMessage.find(filter)
    .sort({ _id: after ? 1 : -1 })
    .limit(size + 1)
    .lean();
  const hasMore = rows.length > size;
  const page = rows.slice(0, size);
  if (!after) page.reverse();
  return { data: page.map((item) => mapCommunityMessage(item, user.userId)), hasMore };
}

export async function sendCommunityMessage({ user, communityId, text, clientMessageId }) {
  await requireCommunityChatMember(user, communityId);
  if (typeof text !== "string" || !text.trim() || text.trim().length > 4000) {
    throw new ValidationError("Enter a message between 1 and 4000 characters");
  }
  if (typeof clientMessageId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(clientMessageId)) {
    throw new ValidationError("Invalid client message id");
  }

  const key = { communityId, senderId: user.userId, clientMessageId };
  const previous = await CommunityChatMessage.findOne(key).lean();
  if (previous) {
    if (previous.text !== text.trim()) {
      throw new ValidationError("This message id was already used for different text");
    }
    return mapCommunityMessage(previous, user.userId);
  }

  await moderateCommunityMessage({ communityId, userId: user.userId, text: text.trim() });
  const profile = await getParticipantProfile(user.userId);
  const senderName = profile?.name || "Creator";

  try {
    const message = await CommunityChatMessage.findOneAndUpdate(
      key,
      { $setOnInsert: { ...key, senderName, text: text.trim() } },
      { upsert: true, new: true, runValidators: true }
    ).lean();
    if (message.text !== text.trim()) {
      throw new ValidationError("This message id was already used for different text");
    }
    return mapCommunityMessage(message, user.userId);
  } catch (error) {
    if (error.code !== 11000) throw error;
    const message = await CommunityChatMessage.findOne(key).lean();
    if (!message) throw error;
    if (message.text !== text.trim()) {
      throw new ValidationError("This message id was already used for different text");
    }
    return mapCommunityMessage(message, user.userId);
  }
}
