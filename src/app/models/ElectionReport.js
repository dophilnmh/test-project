import mongoose from 'mongoose';

const { Schema } = mongoose;

const electionReportSchema = new Schema(
  {
    electionId: {
      type: Schema.Types.ObjectId,
      ref: 'Election',
      required: true,
      index: true,
    },
    version: { type: Number, required: true, min: 1 },
    generatedAt: { type: Date, required: true },
    generatedById: { type: String, default: '' },
    generatedByEmail: { type: String, default: '' },
    generatedByRole: { type: String, default: '' },
    verificationCode: { type: String, required: true },
    contentHash: { type: String, required: true },
    fileHash: { type: String, required: true },
    pdf: { type: Buffer, required: true, select: false },
  },
  { timestamps: true }
);

electionReportSchema.index({ electionId: 1, version: 1 }, { unique: true });

export default mongoose.models.ElectionReport ||
  mongoose.model('ElectionReport', electionReportSchema);
