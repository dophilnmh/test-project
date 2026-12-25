import mongoose from 'mongoose';

const { Schema } = mongoose;

const electionDisputeEvidenceSchema = new Schema(
  {
    electionId: {
      type: Schema.Types.ObjectId,
      ref: 'Election',
      required: true,
      index: true,
    },
    disputeId: {
      type: Schema.Types.ObjectId,
      ref: 'ElectionDispute',
      required: true,
      index: true,
    },
    uploadedById: { type: String, default: '' },
    uploadedByEmail: { type: String, default: '', trim: true, lowercase: true },
    fileName: { type: String, required: true, maxlength: 120 },
    mimeType: {
      type: String,
      enum: ['image/jpeg', 'image/png', 'application/pdf', 'video/mp4'],
      required: true,
    },
    size: { type: Number, required: true, min: 1 },
    sha256: { type: String, required: true, minlength: 64, maxlength: 64 },
    encryptedContent: { type: Buffer, required: true, select: false },
    contentIv: { type: String, required: true, select: false },
    contentAuthTag: { type: String, required: true, select: false },
  },
  { timestamps: true }
);

electionDisputeEvidenceSchema.index({ disputeId: 1, createdAt: 1 });

export default mongoose.models.ElectionDisputeEvidence ||
  mongoose.model('ElectionDisputeEvidence', electionDisputeEvidenceSchema);
