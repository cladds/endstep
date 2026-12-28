"use client";
import Link from "@/components/Link";
import { useUser } from "@/components/useUser";

// Signed-in state for the header, resolved in the browser so the layout never reads cookies.
export default function HeaderAuth() {
  const { user } = useUser();
  return user ? <span className="signed-in">Signed in</span> : <Link href="/login" className="btn">Sign in</Link>;
}
