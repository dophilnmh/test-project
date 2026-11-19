import mongoose from 'mongoose';

const { Schema } = mongoose;

const electionVoteSchema = new Schema(
  {
    electionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Election',
      required: true,
      index: true,
    },
    postId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    candidateId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    branch: { type: String, default: 'Unassigned', trim: true },
    castAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

electionVoteSchema.index({ electionId: 1, branch: 1, postId: 1 });

export default mongoose.models.ElectionVote ||
  mongoose.model('ElectionVote', electionVoteSchema);
