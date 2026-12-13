import mongoose from 'mongoose';

const { Schema } = mongoose;

const electionBoothAttemptSchema = new Schema(
  {
    electionId: {
      type: Schema.Types.ObjectId,
      ref: 'Election',
      required: true,
    },
    clientFingerprint: { type: String, required: true, select: false },
    failedAttempts: { type: Number, default: 0 },
    windowStartedAt: { type: Date, required: true },
    lockedUntil: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

electionBoothAttemptSchema.index(
  { electionId: 1, clientFingerprint: 1 },
  { unique: true }
);
electionBoothAttemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.ElectionBoothAttempt ||
  mongoose.model('ElectionBoothAttempt', electionBoothAttemptSchema);
