import mongoose from 'mongoose';
import ElectionAuditChain from './ElectionAuditChain.js';
import User from './User.js';
import Organizer from './Organizer.js';
import {
  calculateAuditEntryHash,
  GENESIS_AUDIT_HASH,
} from '../../lib/electionAuditChain.js';

const { Schema } = mongoose;
export { calculateAuditEntryHash, GENESIS_AUDIT_HASH };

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
    browserId: { type: String, default: 'Not available', maxlength: 64 },
    sessionIdHash: { type: String, default: 'Not available', maxlength: 64 },
    location: { type: String, default: 'Location not known', maxlength: 160 },
    chainSequence: { type: Number, default: null, min: 1 },
    previousHash: { type: String, default: '' },
    entryHash: { type: String, default: '' },
  },
  { timestamps: true }
);

electionAuditLogSchema.index({ electionId: 1, createdAt: -1 });
electionAuditLogSchema.index(
  { electionId: 1, chainSequence: 1 },
  {
    unique: true,
    partialFilterExpression: { chainSequence: { $type: 'number' } },
  }
);

electionAuditLogSchema.pre('save', function preventAuditMutation() {
  if (!this.isNew) throw new Error('Election audit entries are immutable.');
});

for (const operation of [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
]) {
  electionAuditLogSchema.pre(operation, function preventAuditMutation() {
    throw new Error('Election audit entries are immutable.');
  });
}

const ElectionAuditLog =
  mongoose.models.ElectionAuditLog ||
  mongoose.model('ElectionAuditLog', electionAuditLogSchema);

const auditCreateWrapped = Symbol.for('nimbly.electionAudit.createWrapped');
if (!ElectionAuditLog[auditCreateWrapped]) {
  const originalCreate = ElectionAuditLog.create.bind(ElectionAuditLog);
  const originalInsertMany = ElectionAuditLog.insertMany.bind(ElectionAuditLog);

  async function persistChained(entries, persist, options = {}) {
    if (entries.some((entry) => !entry?.electionId)) {
      throw new Error('Election audit entries require an election id.');
    }
    const docs = entries.map((entry) => ({
      ...(typeof entry?.toObject === 'function' ? entry.toObject() : entry),
    }));
    const accountIds = [...new Set(docs
      .filter((entry) => !entry.metadata?.actorName && mongoose.isValidObjectId(entry.actorId))
      .map((entry) => String(entry.actorId)))];
    if (accountIds.length) {
      const users = await User.find({ _id: { $in: accountIds } })
        .select('name firstName lastName username')
        .session(options.session || null).lean();
      const organizers = await Organizer.find({ _id: { $in: accountIds } })
        .select('organizationName contactName')
        .session(options.session || null).lean();
      const names = new Map([
        ...users.map((user) => [String(user._id), user.name || [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username]),
        ...organizers.map((organizer) => [String(organizer._id), organizer.organizationName || organizer.contactName]),
      ]);
      for (const entry of docs) {
        const name = names.get(String(entry.actorId || ''));
        if (name && !entry.metadata?.actorName) {
          entry.metadata = { ...entry.metadata, actorName: name };
        }
      }
    }
    for (const entry of docs) {
      if (entry.ipAddress === undefined) entry.ipAddress = 'Not available';
      if (entry.userAgent === undefined) entry.userAgent = '';
      if (entry.browserId === undefined) entry.browserId = 'Not available';
      if (entry.sessionIdHash === undefined) {
        entry.sessionIdHash = 'Not available';
      }
      if (entry.location === undefined) entry.location = 'Location not known';
      entry.actorId = String(entry.actorId || '');
      entry.actorEmail = String(entry.actorEmail || '');
      entry.actorRole = String(entry.actorRole || '');
      entry.action = String(entry.action || '').trim();
      entry.details = String(entry.details || '').trim();
      entry.ipAddress = String(entry.ipAddress || '');
      entry.userAgent = String(entry.userAgent || '').slice(0, 500);
      entry.browserId = String(entry.browserId || 'Not available').slice(0, 64);
      entry.sessionIdHash = String(
        entry.sessionIdHash || 'Not available'
      ).slice(0, 64);
      entry.location = String(
        entry.location || 'Location not known'
      ).slice(0, 160);
      entry.metadata = entry.metadata || {};
    }
    await ElectionAuditChain.init();
    const electionIds = [...new Set(docs.map((entry) => String(entry.electionId)))];
    for (const electionId of electionIds) {
      try {
        await ElectionAuditChain.updateOne(
          { _id: electionId },
          {
            $setOnInsert: {
              sequence: 0,
              latestHash: GENESIS_AUDIT_HASH,
            },
          },
          { upsert: true }
        );
      } catch (error) {
        if (error?.code !== 11000) throw error;
        if (!(await ElectionAuditChain.exists({ _id: electionId }))) throw error;
      }
    }

    const append = async (session) => {
      for (const entry of docs) {
        const electionId = entry.electionId;
        if (!electionId) {
          throw new Error('Election audit entries require an election id.');
        }

        const chain = await ElectionAuditChain.findOneAndUpdate(
          { _id: electionId },
          {
            $inc: { sequence: 1 },
          },
          { new: true, session }
        );
        if (!chain) {
          throw new Error('Unable to allocate an election audit sequence.');
        }
        const createdAt = entry.createdAt ? new Date(entry.createdAt) : new Date();
        entry.createdAt = createdAt;
        entry.updatedAt = entry.updatedAt || createdAt;
        entry.chainSequence = chain.sequence;
        entry.previousHash = chain.latestHash || GENESIS_AUDIT_HASH;
        entry.entryHash = calculateAuditEntryHash(entry);

        await ElectionAuditChain.updateOne(
          { _id: electionId, sequence: chain.sequence },
          { $set: { latestHash: entry.entryHash } },
          { session }
        );
      }

      return persist(docs, { ...options, session });
    };

    if (options.session) return append(options.session);

    const session = await mongoose.startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        result = await append(session);
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  ElectionAuditLog.create = async function createChainedAuditEntries(
    documents,
    options
  ) {
    const isArray = Array.isArray(documents);
    const entries = isArray ? documents : [documents];
    return persistChained(
      entries,
      async (docs, transactionOptions) => {
        const created = await originalCreate(docs, transactionOptions);
        return isArray ? created : created[0];
      },
      options
    );
  };

  ElectionAuditLog.insertMany = async function insertChainedAuditEntries(
    documents,
    options
  ) {
    return persistChained(
      documents,
      (docs, transactionOptions) => originalInsertMany(docs, transactionOptions),
      options
    );
  };

  Object.defineProperty(ElectionAuditLog, auditCreateWrapped, { value: true });
}

export default ElectionAuditLog;
