import { useSyncExternalStore } from 'react'
import {
  getAuthState,
  subscribeToAuth,
  loadInitialAuth,
  signInWithEmail,
  signUpWithEmail,
  signOut,
  sendPasswordResetEmail,
  updateUserPassword,
} from './client'

export * from './state'
export * from './errors'
export {
  signInWithEmail,
  signUpWithEmail,
  signOut,
  sendPasswordResetEmail,
  updateUserPassword,
}

const storeListeners = new Set<() => void>()
let disposeAuth: (() => void) | null = null

/**
 * Stable subscribe adapter for `useSyncExternalStore`. Lives at module level
 * so its identity never changes across renders: React only (re-)subscribes on
 * mount/unmount and never on re-render. All components share one Supabase Auth
 * listener (a long list has several `useAuth` per card); it is opened by the
 * first one and released, including the GoTrue subscription, by the last.
 */
function subscribeAuth(onStoreChange: () => void) {
  storeListeners.add(onStoreChange)
  disposeAuth ??= subscribeToAuth(() => {
    for (const listener of storeListeners) listener()
  }).dispose
  return () => {
    storeListeners.delete(onStoreChange)
    if (storeListeners.size > 0) return
    disposeAuth?.()
    disposeAuth = null
  }
}

/**
 * React binding for the auth store: re-renders the component whenever the
 * auth state changes (SIGNED_IN / SIGNED_OUT / TOKEN_REFRESHED / initial).
 */
export function useAuth() {
  return useSyncExternalStore(subscribeAuth, getAuthState)
}

/**
 * Resolves the initial session before rendering protected routes.
 * Safe to await from `beforeLoad`.
 */
export async function ensureAuthLoaded() {
  await loadInitialAuth()
  return getAuthState()
}
