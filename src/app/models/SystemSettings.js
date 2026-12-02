import mongoose from 'mongoose';

const systemSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'global' },
    smsTopUpPaybill: {
      type: String,
      trim: true,
      default: '4093753',
    },
    smsTopUpAccount: {
      type: String,
      trim: true,
      default: 'Emmat',
    },
  },
  { timestamps: true }
);

export default mongoose.models.SystemSettings ||
  mongoose.model('SystemSettings', systemSettingsSchema);
