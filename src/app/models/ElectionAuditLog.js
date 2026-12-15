import mongoose from 'mongoose';

const { Schema } = mongoose;

const electionAuditLogSchema = new Schema(
  {
    electionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Election',
      required: true,
      index: true,
    },
    actorId: { type: String, default: '' },
    actorEmail: { type: String, default: '' },
    actorRole: { type: String, default: '' },
    action: { type: String, required: true, trim: true },
    details: { type: String, default: '', trim: true },
    metadata: { type: Schema.Types.Mixed, default: {} },
    ipAddress: { type: String, default: '' },
    userAgent: { type: String, default: '', maxlength: 500 },
  },
  { timestamps: true }
);

electionAuditLogSchema.index({ electionId: 1, createdAt: -1 });

export default mongoose.models.ElectionAuditLog ||
  mongoose.model('ElectionAuditLog', electionAuditLogSchema);
