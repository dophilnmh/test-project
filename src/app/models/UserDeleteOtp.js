import mongoose from 'mongoose';

const userDeleteOtpSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    email: { type: String, required: true, trim: true, lowercase: true, index: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0, min: 0 },
    expiresAt: { type: Date, required: true, index: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

userDeleteOtpSchema.index({ userId: 1, email: 1 }, { unique: true });

export default mongoose.models.UserDeleteOtp ||
  mongoose.model('UserDeleteOtp', userDeleteOtpSchema);
