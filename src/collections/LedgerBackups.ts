import { APIError, type Access, type CollectionConfig } from 'payload'
import { isChangeId, parseEntries } from '../lib/ledger-data'

const ownerOnly: Access = ({ req }) => req.user?.collection === 'users' ? { owner: { equals: req.user.id } } : false

export const LedgerBackups: CollectionConfig = {
  slug: 'ledger-backups',
  admin: { hidden: true },
  access: {
    create: ({ req }) => req.user?.collection === 'users' && req.context?.mandiBackup === true,
    read: ownerOnly,
    update: () => false,
    delete: () => false,
  },
  hooks: {
    beforeValidate: [({ data, req }) => {
      if (!data || req.user?.collection !== 'users' || req.context?.mandiBackup !== true) throw new APIError('Not allowed', 403)
      const entries = parseEntries(data.entries)
      if (!entries || !isChangeId(data.changeId) || !Number.isSafeInteger(data.revision) || data.revision < 1) throw new APIError('Invalid backup', 400)
      return { owner: req.user.id, revision: data.revision, revisionKey: JSON.stringify([req.user.id, data.revision]), changeId: data.changeId, entries }
    }],
  },
  fields: [
    { name: 'owner', type: 'relationship', relationTo: 'users', index: true, required: true },
    { name: 'revision', type: 'number', index: true, required: true },
    { name: 'revisionKey', type: 'text', unique: true, required: true },
    { name: 'changeId', type: 'text', required: true },
    { name: 'entries', type: 'json', required: true },
  ],
}
