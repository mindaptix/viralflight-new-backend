import assert from "node:assert/strict";
import test from "node:test";
import http from "node:http";
import { once } from "node:events";
import jwt from "jsonwebtoken";
import { io as connectSocket } from "socket.io-client";
import mongoose from "mongoose";

import CommunityMembership from "../src/models/CommunityMembership.js";
import User from "../src/models/User.js";
import { getOnlineUserIds, initChatSocket } from "../src/infrastructure/socket/chatSocket.js";
import {
  communityCountsFor,
  toCommunityDto,
} from "../src/interfaces/http/controllers/engagementController.js";

test("community counts consider only joined, non-banned members and connected user IDs", async (t) => {
  const communityId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  t.mock.method(CommunityMembership, "aggregate", async (pipeline) => {
    assert.deepEqual(pipeline[0].$match, {
      communityId: { $in: [communityId] },
      isJoined: true,
      isBanned: { $ne: true },
    });
    assert.deepEqual(pipeline[1].$group.onlineCount, {
      $sum: { $cond: [{ $in: ["$userId", [userId]] }, 1, 0] },
    });
    return [{ _id: communityId, joinedMemberCount: 7, onlineCount: 1 }];
  });

  const counts = await communityCountsFor([communityId], [String(userId)]);
  assert.deepEqual(counts.get(String(communityId)), {
    joinedMemberCount: 7,
    onlineCount: 1,
  });
});

test("community response exposes actual joined count separately from configured display count", () => {
  const community = { _id: "community", baseMemberCount: 1000 };
  const dto = toCommunityDto(community, null, { joinedMemberCount: 7, onlineCount: 0 });
  assert.equal(dto.memberCount, 1007);
  assert.equal(dto.joinedMemberCount, 7);
  assert.equal(dto.onlineCount, 0);

  const empty = toCommunityDto(community, null);
  assert.equal(empty.joinedMemberCount, 0);
  assert.equal(empty.onlineCount, 0);
});

test("socket presence tracks distinct connected users and removes the last disconnected socket", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "community-presence-test-secret";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  t.mock.method(User, "exists", async () => true);
  t.mock.method(User, "updateOne", async () => ({ acknowledged: true }));

  const server = http.createServer();
  const socketServer = initChatSocket(server);
  const clients = [];
  t.after(async () => {
    for (const client of clients) client.disconnect();
    await socketServer.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}`;

  const firstUser = String(new mongoose.Types.ObjectId());
  const secondUser = String(new mongoose.Types.ObjectId());
  async function open(userId) {
    const client = connectSocket(url, {
      forceNew: true,
      reconnection: false,
      auth: { token: jwt.sign({ userId }, process.env.JWT_SECRET) },
      transports: ["websocket"],
    });
    clients.push(client);
    await new Promise((resolve, reject) => {
      client.once("connect", resolve);
      client.once("connect_error", reject);
    });
    return client;
  }

  const first = await open(firstUser);
  const duplicate = await open(firstUser);
  const second = await open(secondUser);
  assert.deepEqual(new Set(getOnlineUserIds()), new Set([firstUser, secondUser]));

  async function disconnect(client) {
    const socket = socketServer.sockets.sockets.get(client.id);
    const disconnected = once(socket, "disconnect");
    client.disconnect();
    await disconnected;
  }

  await disconnect(first);
  assert.deepEqual(new Set(getOnlineUserIds()), new Set([firstUser, secondUser]));
  await disconnect(duplicate);
  assert.deepEqual(getOnlineUserIds(), [secondUser]);
  await disconnect(second);
  assert.deepEqual(getOnlineUserIds(), []);
});
