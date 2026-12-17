import mongoose from 'mongoose';

const { Schema } = mongoose;

const activityLogSchema = new Schema(
  {
    actorId: { type: String, default: '', index: true },
    actorName: { type: String, default: '', trim: true },
    actorEmail: { type: String, default: '', trim: true, lowercase: true },
    actorRole: { type: String, default: '', trim: true },
    action: { type: String, required: true, trim: true, index: true },
    category: {
      type: String,
      enum: ['auth', 'users', 'organizers', 'events', 'elections', 'tickets', 'payments', 'settings', 'system'],
      default: 'system',
      index: true,
    },
    targetType: { type: String, default: '', trim: true },
    targetId: { type: String, default: '', trim: true },
    targetLabel: { type: String, default: '', trim: true },
    details: { type: String, default: '', trim: true },
    metadata: { type: Schema.Types.Mixed, default: {} },
    outcome: {
      type: String,
      enum: ['attempted', 'succeeded', 'failed'],
      default: 'succeeded',
      index: true,
    },
    ipAddress: { type: String, default: '' },
    userAgent: { type: String, default: '', maxlength: 500 },
    browserId: { type: String, default: 'Not available', maxlength: 64 },
    sessionIdHash: { type: String, default: 'Not available', maxlength: 64 },
    location: { type: String, default: 'Location not known', maxlength: 160 },
  },
  { timestamps: true }
);

activityLogSchema.index({ createdAt: -1 });
activityLogSchema.index({ category: 1, createdAt: -1 });

export default mongoose.models.ActivityLog ||
  mongoose.model('ActivityLog', activityLogSchema);
