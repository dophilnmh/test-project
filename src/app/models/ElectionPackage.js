import mongoose from 'mongoose';

const { Schema } = mongoose;

const electionPackageSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    category: { type: String, required: true, trim: true, lowercase: true },
    candidateLimit: { type: Number, required: true, min: 1 },
    voterLimit: { type: Number, required: true, min: 1 },
    basePrice: { type: Number, required: true, min: 0 },
    candidateUnitPrice: { type: Number, default: 0, min: 0 },
    voterUnitPrice: { type: Number, default: 0, min: 0 },
    currency: { type: String, default: 'KES', enum: ['KES'] },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

electionPackageSchema.index({ category: 1, isActive: 1 });

export default mongoose.models.ElectionPackage ||
  mongoose.model('ElectionPackage', electionPackageSchema);
