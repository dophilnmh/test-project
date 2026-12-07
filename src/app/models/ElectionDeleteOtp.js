import mongoose from 'mongoose';

const electionDeleteOtpSchema = new mongoose.Schema(
  {
    electionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Election',
      required: true,
      index: true,
    },
    email: { type: String, required: true, trim: true, index: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true, index: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

electionDeleteOtpSchema.index(
  { electionId: 1, email: 1 },
  { unique: true }
);

export default mongoose.models.ElectionDeleteOtp ||
  mongoose.model('ElectionDeleteOtp', electionDeleteOtpSchema);
