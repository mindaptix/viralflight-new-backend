import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import test from "node:test";
import jwt from "jsonwebtoken";
import express from "express";
import engagementRoutes from "../src/interfaces/http/routes/engagementRoutes.js";
import { errorMiddleware } from "../src/shared/http/errorMiddleware.js";
import mongoose from "mongoose";
import { io as connectSocket } from "socket.io-client";

import Community from "../src/models/Community.js";
import CommunityMembership from "../src/models/CommunityMembership.js";
import CommunityChatMessage from "../src/models/CommunityChatMessage.js";
import InfluencerProfile from "../src/models/InfluencerProfile.js";
import User from "../src/models/User.js";
import { initChatSocket } from "../src/infrastructure/socket/chatSocket.js";
import { listCommunityMessages } from "../src/application/community/communityChatService.js";

test("community group chat persists messages, delivers to members, rejects outsiders, and deduplicates retries", { timeout: 10000 }, async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "group-chat-local-test-secret";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  const communityId = String(new mongoose.Types.ObjectId());
  const senderId = String(new mongoose.Types.ObjectId());
  const receiverId = String(new mongoose.Types.ObjectId());
  const outsiderId = String(new mongoose.Types.ObjectId());
  const members = new Set([senderId, receiverId]);
  const stored = [];
  const asUser = (userId) => ({ userId, role: "influencer" });
  const keyMatches = (item, key) => Object.keys(key).every((field) => String(item[field]) === String(key[field]));

  t.mock.method(User, "exists", async () => true);
  t.mock.method(User, "updateOne", async () => ({ acknowledged: true }));
  t.mock.method(User, "findById", (id) => ({
    lean: async () => ({ _id: id, role: "influencer", displayName: "Real Creator" }),
  }));
  t.mock.method(InfluencerProfile, "findOne", () => ({ lean: async () => null }));
  t.mock.method(Community, "exists", async ({ _id }) => String(_id) === communityId);
  t.mock.method(CommunityMembership, "exists", async ({ userId }) => members.has(String(userId)));
  t.mock.method(CommunityMembership, "findOne", async () => ({ isBanned: false }));
  t.mock.method(CommunityMembership, "find", ({ userId }) => ({
    select: () => ({
      lean: async () => userId.$in.filter((id) => members.has(id)).map((id) => ({ userId: id })),
    }),
  }));
  t.mock.method(CommunityChatMessage, "findOne", (key) => ({
    lean: async () => stored.find((item) => keyMatches(item, key)),
  }));
  t.mock.method(CommunityChatMessage, "findOneAndUpdate", (key, update) => ({
    lean: async () => {
      let item = stored.find((row) => keyMatches(row, key));
      if (!item) {
        item = { ...update.$setOnInsert, _id: new mongoose.Types.ObjectId(), createdAt: new Date() };
        stored.push(item);
      }
      return item;
    },
  }));
  t.mock.method(CommunityChatMessage, "find", (filter) => ({
    sort: (order) => ({
      limit: (size) => ({
        lean: async () => stored.filter((item) => String(item.communityId) === filter.communityId)
          .sort((a, b) => order._id * String(a._id).localeCompare(String(b._id))).slice(0, size),
      }),
    }),
  }));

  const app = express();
  app.use(express.json());
  app.use("/api/v1", engagementRoutes);
  app.use(errorMiddleware);
  const server = http.createServer(app);
  const io = initChatSocket(server);
  const clients = [];
  t.after(async () => {
    for (const client of clients) client.disconnect();
    await io.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}`;
  async function connect(userId) {
    const socket = connectSocket(url, {
      forceNew: true,
      reconnection: false,
      auth: { token: jwt.sign(asUser(userId), process.env.JWT_SECRET) },
      transports: ["websocket"],
    });
    clients.push(socket);
    await new Promise((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("connect_error", reject);
    });
    return socket;
  }
  const sender = await connect(senderId);
  const receiver = await connect(receiverId);
  const outsider = await connect(outsiderId);
  const sendAck = (socket, event, payload) => socket.timeout(2000).emitWithAck(event, payload);
  assert.equal((await sendAck(sender, "join_community", { communityId })).success, true);
  assert.equal((await sendAck(receiver, "join_community", { communityId })).success, true);
  assert.equal((await sendAck(outsider, "join_community", { communityId })).success, false);
  assert.equal((await sendAck(outsider, "send_community_message", {
    communityId, text: "not allowed", clientMessageId: "outsider-message",
  })).success, false);

  const incoming = once(receiver, "community_message");
  const ownMessage = once(sender, "community_message");
  const payload = { communityId, text: "Hello creators", clientMessageId: "first-message" };
  const sent = await sendAck(sender, "send_community_message", payload);
  assert.equal(sent.success, true);
  const [received] = await incoming;
  const [echo] = await ownMessage;
  assert.equal(received.id, sent.data.id);
  assert.equal(received.senderName, "Real Creator");
  assert.equal(received.isMine, false);
  assert.equal(echo.isMine, true);

  const replay = await sendAck(sender, "send_community_message", payload);
  assert.equal(replay.data.id, sent.data.id);
  assert.equal(stored.length, 1);
  const history = await listCommunityMessages({ user: asUser(receiverId), communityId });
  assert.equal(history.data[0].text, "Hello creators");
  assert.equal(history.data[0].isMine, false);

  const messageUrl = `${url}/api/v1/communities/${communityId}/messages`;
  const headers = (id) => ({
    Authorization: `Bearer ${jwt.sign(asUser(id), process.env.JWT_SECRET)}`,
    "Content-Type": "application/json",
  });
  const httpHistory = await fetch(messageUrl, { headers: headers(receiverId) });
  assert.equal(httpHistory.status, 200);
  assert.equal((await httpHistory.json()).data[0].id, sent.data.id);
  const httpRetry = await fetch(messageUrl, {
    method: "POST", headers: headers(senderId),
    body: JSON.stringify(payload),
  });
  assert.equal(httpRetry.status, 200);
  assert.equal((await httpRetry.json()).data.id, sent.data.id);
  assert.equal(stored.length, 1);
  assert.equal((await fetch(messageUrl, { headers: headers(outsiderId) })).status, 403);
  await assert.rejects(listCommunityMessages({ user: asUser(outsiderId), communityId }), /Join this community/);

  members.delete(receiverId);
  const second = await sendAck(sender, "send_community_message", {
    communityId, text: "New message", clientMessageId: "second-message",
  });
  assert.equal(second.success, true);
  await assert.rejects(listCommunityMessages({ user: asUser(receiverId), communityId }), /Join this community/);
});
