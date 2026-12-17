import assert from "node:assert/strict";
import test from "node:test";

import {
  getParticipantProfile,
  mobileLookupCandidates,
  resolveConversationRecipient,
  resolveParticipantDisplayName,
} from "../src/application/chat/ChatService.js";
import User from "../src/models/User.js";
import InfluencerProfile from "../src/models/InfluencerProfile.js";
import AgencyProfile from "../src/models/AgencyProfile.js";
import BrandProfile from "../src/models/BrandProfile.js";
import CampaignApplication from "../src/models/CampaignApplication.js";

test("chat matches Indian mobile numbers with or without country code", () => {
  assert.deepEqual(mobileLookupCandidates("+91 62845-47315"), [
    "+91 62845-47315",
    "916284547315",
    "6284547315",
    "+916284547315",
  ]);
});

test("chat uses influencer profile name before generic fallbacks", () => {
  assert.equal(
    resolveParticipantDisplayName({
      role: "influencer",
      user: { displayName: "Login Name" },
      profile: { name: "Deeksha Sharma" },
    }),
    "Deeksha Sharma",
  );
});

test("chat uses login display name when influencer profile name is empty", () => {
  assert.equal(
    resolveParticipantDisplayName({
      role: "influencer",
      user: { displayName: "Aarav Creator" },
      profile: { name: "" },
    }),
    "Aarav Creator",
  );
});

test("chat can use connected Instagram handle for an older creator profile", () => {
  assert.equal(
    resolveParticipantDisplayName({
      role: "influencer",
      user: null,
      profile: { instagram: { handle: "creator.handle" } },
    }),
    "creator.handle",
  );
});

test("chat can use a connected LinkedIn name for an older creator profile", () => {
  assert.equal(
    resolveParticipantDisplayName({
      role: "influencer",
      user: null,
      profile: { linkedin: { name: "Ananya Sharma" } },
    }),
    "Ananya Sharma",
  );
});

test("chat skips a generic profile name when the influencer has a real login name", () => {
  assert.equal(
    resolveParticipantDisplayName({
      role: "influencer",
      user: { displayName: "Ananya Sharma" },
      profile: { name: " Creator " },
    }),
    "Ananya Sharma",
  );
});

test("chat only shows Creator when no identity field exists", () => {
  assert.equal(
    resolveParticipantDisplayName({
      role: "influencer",
      user: null,
      profile: null,
    }),
    "Creator",
  );
});

test("chat resolves a profile linked to a missing login user ID", async (t) => {
  const userId = "6ae1f23eff39d262e88dd96f";
  const result = (value) => ({ lean: async () => value });
  t.mock.method(User, "findById", () => result(null));
  t.mock.method(InfluencerProfile, "findOne", (query) => {
    assert.deepEqual(query.$or, [{ _id: userId }, { userId }]);
    return result({ userId, name: "Actual Creator" });
  });
  t.mock.method(AgencyProfile, "findOne", () => result(null));
  t.mock.method(BrandProfile, "findOne", () => result(null));
  const participant = await getParticipantProfile(userId);
  assert.equal(participant.name, "Actual Creator");
  assert.equal(participant.userId, userId);
});

test("chat uses only the matching campaign application for a missing participant", async (t) => {
  const recipientId = "6ae1f23eff39d262e88dd96f";
  const campaignId = "6ac5ece106e250b4596c248a";
  t.mock.method(CampaignApplication, "findOne", (query) => {
    assert.deepEqual(query, {
      campaignId,
      $or: [
        { influencerUserId: recipientId },
        { influencerProfileId: recipientId },
      ],
    });
    return { select: () => ({ lean: async () => ({ influencerName: "Ananya Sharma" }) }) };
  });
  const participant = await resolveConversationRecipient({
    recipientId, campaignId, viewerRole: "agency", profile: null,
  });
  assert.equal(participant.name, "Ananya Sharma");
  assert.equal(participant.userId, recipientId);
  assert.equal(participant.role, "influencer");
});
