import mongoose from "mongoose";

const communityChatMessageSchema = new mongoose.Schema(
  {
    communityId: { type: mongoose.Schema.Types.ObjectId, ref: "Community", required: true },
    senderId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    senderName: { type: String, required: true, trim: true },
    text: { type: String, required: true, trim: true, maxlength: 4000 },
    clientMessageId: { type: String, required: true, trim: true, maxlength: 100 },
  },
  { timestamps: true }
);

communityChatMessageSchema.index({ communityId: 1, _id: -1 });
communityChatMessageSchema.index(
  { communityId: 1, senderId: 1, clientMessageId: 1 },
  { unique: true }
);

export default mongoose.models.CommunityChatMessage ||
  mongoose.model("CommunityChatMessage", communityChatMessageSchema, "community_chat_messages");
