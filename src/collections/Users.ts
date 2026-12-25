import type { CollectionConfig } from 'payload'

export const Users: CollectionConfig = {
  slug: 'users',
  auth: { tokenExpiration: 60 * 60 * 24 * 7, maxLoginAttempts: 5, lockTime: 60_000 },
  admin: { hidden: true },
  access: {
    admin: () => false,
    create: ({ req }) => req.context?.mandiSignup === true,
    read: ({ req }) => req.user?.collection === 'users' ? { id: { equals: req.user.id } } : false,
    update: () => false,
    delete: () => false,
  },
  fields: [],
}
