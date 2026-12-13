import mongoose from 'mongoose';

const { Schema } = mongoose;

const electionOrganizerKycSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    legalName: { type: String, required: true, trim: true, maxlength: 160 },
    country: { type: String, required: true, trim: true, maxlength: 100 },
    idType: {
      type: String,
      required: true,
      enum: ['national_id', 'passport'],
    },
    encryptedIdNumber: { type: String, required: true, select: false },
    document: { type: Buffer, required: true, select: false },
    documentIv: { type: String, required: true, select: false },
    documentAuthTag: { type: String, required: true, select: false },
    documentMimeType: {
      type: String,
      required: true,
      enum: ['image/jpeg', 'image/png', 'application/pdf'],
    },
    documentFileName: { type: String, required: true, maxlength: 120 },
    documentSize: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    submittedAt: { type: Date, required: true, default: Date.now },
    reviewedAt: { type: Date, default: null },
    reviewedByName: { type: String, default: '' },
    reviewedByEmail: { type: String, default: '' },
    reviewNote: { type: String, default: '', maxlength: 1000 },
  },
  { timestamps: true }
);

export default mongoose.models.ElectionOrganizerKyc ||
  mongoose.model('ElectionOrganizerKyc', electionOrganizerKycSchema);
