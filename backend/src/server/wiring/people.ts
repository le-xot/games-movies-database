import type { GatewayDeps } from '@backend/gateway'
import type { Authenticator } from '@backend/gateway/auth'
import type { AccountMergeService } from '@backend/modules/auth/account-merge.service'
import type { AuthService } from '@backend/modules/auth/auth.service'
import type { UserService } from '@backend/modules/user/user.service'

export interface PeopleServices {
  users: UserService
  auth: Authenticator
  authService?: AuthService
  accountMerge: AccountMergeService
}

/** Порты пользователей и сессии: домен уже отдаёт то, что объявляет гейтвей. */
export function peoplePorts({
  users,
  auth,
  authService,
  accountMerge,
}: PeopleServices): Pick<GatewayDeps, 'users' | 'authSession' | 'authMerge' | 'auth'> {
  return {
    users: {
      getAll: () => users.getAllUsersWithAccounts(),
      getOwner: () => users.getOwnerProfile(),
      getById: (id) => users.getUserById(id),
      getAccounts: (id) => users.getLinkedAccounts(id),
      remove: (id) => users.deleteUserById(id),
      merge: (targetId, sourceUserId) => users.mergeUsers(targetId, sourceUserId),
      ...(authService
        ? { issueToken: (userId: string) => authService.issueSessionToken(userId) }
        : {}),
    },
    authSession: {
      getAccounts: (userId) => users.getLinkedAccounts(userId),
      unlinkAccount: (userId, platform) => users.unlinkPlatformAccount(userId, platform),
      ...(authService
        ? { issueToken: (userId: string) => authService.issueSessionToken(userId) }
        : {}),
      updateLogin: (userId, login) => users.updateLogin(userId, login),
      getCustomization: (userId) => users.getCustomization(userId),
      updateCustomization: (userId, data) => users.updateCustomization(userId, data),
      deleteUser: (userId) => users.deleteUserById(userId),
      revokeSessions: (userId) => users.revokeSessions(userId),
      cancelPendingMerge: (userId, token) => accountMerge.cancelPendingMerge(userId, token),
      uploadAvatar: (userId, buffer) => users.uploadAvatar(userId, buffer),
      deleteAvatar: (userId) => users.deleteAvatar(userId),
    },
    authMerge: {
      getPending: (userId, token) => accountMerge.getPendingMerge(userId, token),
      cancelPending: (userId, token) => accountMerge.cancelPendingMerge(userId, token),
      confirmMerge: (userId, token, targetUserId) =>
        accountMerge.confirmPendingMerge(userId, token, targetUserId),
    },
    auth,
  }
}
