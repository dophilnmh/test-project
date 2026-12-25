import mongoose from 'mongoose';

const { Schema } = mongoose;

const evidenceReferenceSchema = new Schema(
  {
    evidenceId: {
      type: Schema.Types.ObjectId,
      ref: 'ElectionDisputeEvidence',
      required: true,
    },
    fileName: { type: String, required: true, maxlength: 120 },
    mimeType: {
      type: String,
      enum: ['image/jpeg', 'image/png', 'application/pdf', 'video/mp4'],
      required: true,
    },
    size: { type: Number, required: true, min: 1 },
    sha256: { type: String, required: true, minlength: 64, maxlength: 64 },
  },
  { _id: false }
);

const electionDisputeSchema = new Schema(
  {
    electionId: {
      type: Schema.Types.ObjectId,
      ref: 'Election',
      required: true,
      index: true,
    },
    filedById: { type: String, default: '' },
    filedByEmail: { type: String, default: '', trim: true, lowercase: true },
    filedByRole: { type: String, required: true, trim: true },
    branchName: { type: String, default: '', trim: true },
    workflowStage: {
      type: String,
      enum: ['observer', 'branch_admin', 'organizer', 'superadmin'],
      default: undefined,
    },
    forwardedAt: { type: Date, default: null },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    category: {
      type: String,
      enum: [
        'voting',
        'voter_register',
        'eligibility',
        'payment',
        'security',
        'other',
      ],
      required: true,
    },
    statement: { type: String, required: true, trim: true, maxlength: 5000 },
    status: {
      type: String,
      enum: ['open', 'under_review', 'resolved', 'rejected'],
      default: 'open',
      index: true,
    },
    evidence: { type: [evidenceReferenceSchema], default: [] },
    resolution: { type: String, default: '', trim: true, maxlength: 2000 },
    reviewedById: { type: String, default: '' },
    reviewedByEmail: { type: String, default: '', trim: true, lowercase: true },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

electionDisputeSchema.index({ status: 1, createdAt: -1 });
electionDisputeSchema.index({ electionId: 1, createdAt: -1 });
electionDisputeSchema.index({ workflowStage: 1, forwardedAt: -1 });

export default mongoose.models.ElectionDispute ||
  mongoose.model('ElectionDispute', electionDisputeSchema);
