import mongoose from 'mongoose';

const { Schema } = mongoose;

const electionPaymentSchema = new Schema(
  {
    electionId: {
      type: Schema.Types.ObjectId,
      ref: 'Election',
      required: true,
      index: true,
    },
    paymentType: {
      type: String,
      enum: ['hosting'],
      default: 'hosting',
    },
    method: { type: String, enum: ['paystack', 'mpesa', 'manual'], required: true },
    status: {
      type: String,
      enum: ['pending', 'paid', 'failed'],
      default: 'pending',
      index: true,
    },
    amount: { type: Number, required: true, min: 1 },
    currency: { type: String, default: 'KES', enum: ['KES'] },
    reference: { type: String, required: true, unique: true, index: true },
    checkoutRequestId: { type: String, default: undefined },
    merchantRequestId: { type: String, default: '' },
    payerEmail: { type: String, default: '' },
    payerPhone: { type: String, default: '' },
    providerReceipt: { type: String, default: '' },
    resultDesc: { type: String, default: '' },
    paidAt: { type: Date, default: null },
    confirmedBy: { type: String, default: '' },
    confirmedAt: { type: Date, default: null },
    verificationMetadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

electionPaymentSchema.index({ electionId: 1, createdAt: -1 });
electionPaymentSchema.index(
  { checkoutRequestId: 1 },
  { unique: true, sparse: true }
);

export default mongoose.models.ElectionPayment ||
  mongoose.model('ElectionPayment', electionPaymentSchema);
