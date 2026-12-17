import mongoose from 'mongoose';

const { Schema } = mongoose;

const electionAuditChainSchema = new Schema(
  {
    _id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Election',
    },
    sequence: { type: Number, default: 0, min: 0 },
    latestHash: { type: String, required: true },
  },
  { versionKey: false, collection: 'electionauditchains' }
);

export default mongoose.models.ElectionAuditChain ||
  mongoose.model('ElectionAuditChain', electionAuditChainSchema);
