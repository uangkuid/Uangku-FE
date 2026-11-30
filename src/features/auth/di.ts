import { AuthRepositoryImpl } from './data/AuthRepositoryImpl'
import { SecretKeyStorage } from './data/local/SecretKeyStorage'
import {
  findRememberedSecretKeyUseCase,
  restoreSessionUseCase,
  signOutUseCase,
} from './domain/usecase/session'
import { signInUseCase } from './domain/usecase/signIn'

/**
 * The auth feature's composition root, like a hand-written Hilt module: it builds the repositories
 * and hands the presentation layer use cases bound to them. Tests mock this module to pass fakes.
 */
const authRepository = new AuthRepositoryImpl()
const secretKeyStorage = new SecretKeyStorage()

export const authUseCases = {
  restoreSession: restoreSessionUseCase(authRepository),
  signIn: signInUseCase(authRepository, secretKeyStorage),
  signOut: signOutUseCase(authRepository),
  findRememberedSecretKey: findRememberedSecretKeyUseCase(secretKeyStorage),
}

export type AuthUseCases = typeof authUseCases
