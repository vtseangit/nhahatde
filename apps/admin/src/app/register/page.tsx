import { redirect } from "next/navigation";

/** Legacy registration URL: account management is available only to signed-in Owners. */
export default function LegacyRegistrationPage() {
  redirect("/login");
}
