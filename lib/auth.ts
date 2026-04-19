import type { NextAuthOptions } from "next-auth";
import { getServerSession } from "next-auth";
import GitHubProvider from "next-auth/providers/github";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/lib/db/client";
import { ensureDemoOrg } from "@/lib/db/queries";

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  session: { strategy: "jwt" },
  providers: [
    GitHubProvider({
      clientId: process.env.GITHUB_CLIENT_ID ?? "",
      clientSecret: process.env.GITHUB_CLIENT_SECRET ?? "",
    }),
  ],
  pages: { signIn: "/login" },
  callbacks: {
    async session({ session, token }) {
      if (session.user && token.sub) {
        (session.user as { id?: string }).id = token.sub;
      }
      return session;
    },
    async signIn() {
      return true;
    },
  },
};

export function isDemoMode() {
  return (
    process.env.CLARITY_USE_MOCKS === "true" ||
    !process.env.GITHUB_CLIENT_ID ||
    !process.env.GITHUB_CLIENT_SECRET
  );
}

const DEMO_USER_EMAIL = "demo@clarity.local";

async function ensureDemoUser() {
  let user = await prisma.user.findUnique({ where: { email: DEMO_USER_EMAIL } });
  if (!user) {
    user = await prisma.user.create({
      data: { email: DEMO_USER_EMAIL, name: "Demo User" },
    });
  }
  const org = await ensureDemoOrg();
  const membership = await prisma.orgMember.findFirst({
    where: { userId: user.id, orgId: org.id },
  });
  if (!membership) {
    await prisma.orgMember.create({
      data: { userId: user.id, orgId: org.id, role: "OWNER" },
    });
  }
  return user;
}

/**
 * Resolves the acting user id. In demo mode (no OAuth configured or mocks on),
 * transparently backs every request with a persistent demo user so the product
 * is fully navigable without sign-in.
 */
export async function resolveUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  if (session?.user?.id) return session.user.id;
  if (isDemoMode()) {
    const user = await ensureDemoUser();
    return user.id;
  }
  return null;
}
