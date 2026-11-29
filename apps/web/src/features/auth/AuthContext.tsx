/**
 * Auth state: the current user, loaded from GET /auth/me (session cookie).
 * Login / register / logout are mutations that refresh the `me` query.
 * The session cookie `lomi_session` is httpOnly; the client never sees it.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import type { UserPublic } from "@lomi-study/shared";
import {
  changePassword as apiChangePassword,
  fetchMe,
  login as apiLogin,
  logout as apiLogout,
  register as apiRegister,
} from "../../lib/api";
import type { ChangePasswordInput, LoginInput, RegisterInput } from "../../lib/api";

interface AuthContextValue {
  user: UserPublic | null;
  isLoading: boolean;
  login: (input: LoginInput) => Promise<UserPublic>;
  register: (input: RegisterInput) => Promise<UserPublic>;
  logout: () => Promise<void>;
  /** Change the current user's password; refreshes `me` so the
   * mustChangePassword flag clears on success. */
  changePassword: (input: ChangePasswordInput) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  isLoading: false,
  login: async () => {
    throw new Error("AuthProvider not mounted");
  },
  register: async () => {
    throw new Error("AuthProvider not mounted");
  },
  logout: async () => undefined,
  changePassword: async () => {
    throw new Error("AuthProvider not mounted");
  },
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const meQuery = useQuery({
    queryKey: ["me"],
    queryFn: fetchMe,
    retry: false,
    staleTime: 60_000,
  });

  const loginMutation = useMutation({
    mutationFn: apiLogin,
    onSuccess: (user) => {
      queryClient.setQueryData(["me"], user);
    },
  });

  const registerMutation = useMutation({
    mutationFn: apiRegister,
    onSuccess: (user) => {
      queryClient.setQueryData(["me"], user);
    },
  });

  const logoutMutation = useMutation({
    mutationFn: apiLogout,
    onSettled: () => {
      queryClient.setQueryData(["me"], null);
      void queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: apiChangePassword,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });

  const value: AuthContextValue = {
    user: meQuery.data ?? null,
    isLoading: meQuery.isLoading,
    login: async (input: LoginInput) => loginMutation.mutateAsync(input),
    register: async (input: RegisterInput) => registerMutation.mutateAsync(input),
    logout: async () => {
      await logoutMutation.mutateAsync();
    },
    changePassword: async (input: ChangePasswordInput) => {
      await changePasswordMutation.mutateAsync(input);
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
