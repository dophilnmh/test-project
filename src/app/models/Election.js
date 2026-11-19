import mongoose from 'mongoose';

const { Schema } = mongoose;

const candidateSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
  }
);

const postSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    candidates: { type: [candidateSchema], default: [] },
  }
);

const voterSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    membershipId: { type: String, required: true, trim: true },
    email: { type: String, default: '', trim: true, lowercase: true },
    branch: { type: String, default: '', trim: true },
    votingCodeHash: { type: String, default: '', select: false },
    votingCodeFingerprint: { type: String, default: undefined, select: false },
    encryptedVotingCode: { type: String, default: undefined, select: false },
    votedPosts: { type: [String], default: [] },
    abstainedPosts: { type: [String], default: [] },
    ballotOpenedAt: { type: Date, default: null },
    receiptHash: { type: String, default: undefined, select: false },
    encryptedReceipt: { type: String, default: undefined, select: false },
    receiptIssuedAt: { type: Date, default: null },
    failedVotingCodeAttempts: { type: Number, default: 0, min: 0 },
    votingCodeLockedUntil: { type: Date, default: null },
  },
  { _id: false }
);

const electionSchema = new Schema(
  {
    electionName: { type: String, required: true, trim: true },
    cooperativeName: { type: String, required: true, trim: true },
    electionDate: { type: Date, required: true },
    electionSuperAdminEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    electionSuperAdminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    createdByEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    branches: { type: [String], default: [] },
    posts: { type: [postSchema], default: [] },
    voters: { type: [voterSchema], default: [] },
    status: {
      type: String,
      enum: [
        'draft',
        'pending_approval',
        'approved',
        'rejected',
        'activated',
      ],
      default: 'draft',
      index: true,
    },
    votingStatus: {
      type: String,
      enum: ['closed', 'open'],
      default: 'closed',
      index: true,
    },
    openedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
    closeConfirmationCodeHash: {
      type: String,
      default: undefined,
      select: false,
    },
    closeConfirmationExpiresAt: { type: Date, default: null, select: false },
    closeConfirmationFailedAttempts: { type: Number, default: 0, select: false },
    rejectionReason: { type: String, default: '' },
    approvedAt: { type: Date, default: null },
    approvedByEmail: { type: String, default: '' },
    activatedAt: { type: Date, default: null },
    activationCodeHash: { type: String, default: undefined, select: false },
  },
  { timestamps: true }
);

electionSchema.index({ status: 1, createdAt: -1 });

export default mongoose.models.Election ||
  mongoose.model('Election', electionSchema);
