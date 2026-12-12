import { Suspense } from "react";
import ApprovalCompletion from "./approval-completion";

export default function AdminRegistrationApprovalPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  return <Suspense fallback={<main className="login-wrap"><section className="login-card"><h1>Đang xác minh…</h1></section></main>}>
    <ApprovalPage searchParams={searchParams} />
  </Suspense>;
}

async function ApprovalPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const { email = "" } = await searchParams;
  return <ApprovalCompletion email={email} />;
}
