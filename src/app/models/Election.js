import mongoose from 'mongoose';

const { Schema } = mongoose;

const candidateSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    photoUrl: { type: String, default: '', trim: true },
    logoUrl: { type: String, default: '', trim: true },
    slogan: { type: String, default: '', trim: true, maxlength: 240 },
    branch: { type: String, default: '', trim: true },
  }
);

const postSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    candidates: { type: [candidateSchema], default: [] },
  }
);

const candidateApplicationSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    fullNameLower: { type: String, required: true, trim: true, lowercase: true },
    photoUrl: { type: String, required: true, trim: true },
    logoUrl: { type: String, required: true, trim: true },
    slogan: { type: String, default: '', trim: true, maxlength: 240 },
    branch: { type: String, required: true, trim: true },
    postId: { type: Schema.Types.ObjectId, required: true },
    postName: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
    },
  },
  { timestamps: true }
);

const endTimeAdjustmentRequestSchema = new Schema(
  {
    originalEndAt: { type: Date, default: null },
    requestedDuration: { type: Number, min: 1, default: null },
    durationUnit: {
      type: String,
      enum: ['minutes', 'hours'],
      default: 'minutes',
    },
    requestedEndAt: { type: Date, required: true },
    approvedEndAt: { type: Date, default: null },
    reason: {
      type: String,
      enum: ['system_downtime', 'other'],
      required: true,
    },
    details: { type: String, required: true, trim: true, maxlength: 1000 },
    requestedById: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    requestedByName: { type: String, default: '', trim: true, maxlength: 120 },
    requestedByEmail: { type: String, required: true, trim: true, lowercase: true },
    requestedAt: { type: Date, default: Date.now },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    reviewedByEmail: { type: String, default: '' },
    reviewedById: { type: String, default: '' },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, default: '', trim: true, maxlength: 1000 },
    notificationSentAt: { type: Date, default: null },
    notificationError: { type: String, default: '', maxlength: 500 },
  },
  { timestamps: true }
);

const voterSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    membershipId: { type: String, required: true, trim: true },
    email: { type: String, default: '', trim: true, lowercase: true },
    phone: { type: String, default: '', trim: true },
    branch: { type: String, default: '', trim: true },
    className: { type: String, default: '', trim: true },
    identityNumber: { type: String, default: '', trim: true },
    votingCodeHash: { type: String, default: '', select: false },
    votingCodeFingerprint: { type: String, default: undefined, select: false },
    encryptedVotingCode: { type: String, default: undefined, select: false },
    votedPosts: { type: [String], default: [] },
    abstainedPosts: { type: [String], default: [] },
    skippedPosts: { type: [String], default: [] },
    ballotOpenedAt: { type: Date, default: null },
    receiptHash: { type: String, default: undefined, select: false },
    encryptedReceipt: { type: String, default: undefined, select: false },
    receiptIssuedAt: { type: Date, default: null },
    failedVotingCodeAttempts: { type: Number, default: 0, min: 0 },
    votingCodeLockedUntil: { type: Date, default: null },
    votingSessionHash: { type: String, default: undefined, select: false },
    votingSessionExpiresAt: { type: Date, default: null, select: false },
    votingSessionMethod: {
      type: String,
      enum: ['online', 'booth'],
      default: 'online',
      select: false,
    },
    boothAccessCodeHash: { type: String, default: undefined, select: false },
    boothAccessCodeFingerprint: {
      type: String,
      default: undefined,
      select: false,
    },
    boothAccessCodeExpiresAt: {
      type: Date,
      default: null,
      select: false,
    },
  },
  { _id: false }
);

const electionSchema = new Schema(
  {
    electionName: { type: String, required: true, trim: true },
    cooperativeName: { type: String, required: true, trim: true },
    venue: { type: String, default: '', trim: true, maxlength: 120 },
    electionDate: { type: Date, required: true },
    electionStartAt: { type: Date, default: null },
    electionEndAt: { type: Date, default: null },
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
    physicalVotingEnabled: { type: Boolean, default: false },
    voterRegisterStatus: {
      type: String,
      enum: ['not_submitted', 'pending_review', 'approved', 'rejected'],
      default: 'not_submitted',
      index: true,
    },
    voterRegisterFingerprint: { type: String, default: '', select: false },
    voterRegisterReviewedAt: { type: Date, default: null },
    voterRegisterReviewedBy: { type: String, default: '' },
    voterRegisterReviewNote: { type: String, default: '' },
    posts: { type: [postSchema], default: [] },
    candidateApplications: { type: [candidateApplicationSchema], default: [] },
    endTimeAdjustmentRequests: {
      type: [endTimeAdjustmentRequestSchema],
      default: [],
    },
    voters: { type: [voterSchema], default: [] },
    status: {
      type: String,
      enum: [
        'draft',
        'pending_approval',
        'approved',
        'rejected',
        'activated',
        'completed',
      ],
      default: 'draft',
      index: true,
    },
    lifecycleStatus: {
      type: String,
      enum: [
        'draft',
        'pending_approval',
        'approved',
        'active',
        'completed',
        'declined',
      ],
      default: 'draft',
      index: true,
    },
    electionCategory: { type: String, default: 'general', trim: true, index: true },
    organizerName: { type: String, default: '', trim: true },
    organizerPhone: { type: String, default: '', trim: true },
    organizerOrganization: { type: String, default: '', trim: true },
    expectedCandidateCount: { type: Number, default: 0, min: 0 },
    expectedVoterCount: { type: Number, default: 0, min: 0 },
    packageSnapshot: {
      packageId: { type: Schema.Types.ObjectId, default: null },
      name: { type: String, default: '' },
      category: { type: String, default: '' },
      candidateLimit: { type: Number, default: 0 },
      voterLimit: { type: Number, default: 0 },
      basePrice: { type: Number, default: 0 },
      candidateUnitPrice: { type: Number, default: 0 },
      voterUnitPrice: { type: Number, default: 0 },
      amount: { type: Number, default: 0 },
      currency: { type: String, default: 'KES' },
    },
    paymentStatus: {
      type: String,
      enum: ['not_required', 'pending', 'paid', 'failed'],
      default: 'not_required',
      index: true,
    },
    requestAccessTokenHash: { type: String, default: '', select: false },
    activationCodeExpiresAt: { type: Date, default: null, select: false },
    activationCodeUsedAt: { type: Date, default: null },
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
