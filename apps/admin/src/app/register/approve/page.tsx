import { redirect } from "next/navigation";

/** Old email callbacks no longer create Admin accounts. */
export default function LegacyApprovalPage() {
  redirect("/login");
}
