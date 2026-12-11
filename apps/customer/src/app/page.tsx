import Storefront from "@/components/storefront";
import { createSupabaseServerClient } from "@nha-hat-de/shared/supabase/server";

export const instant = false;

export default async function Home() {
  const db=await createSupabaseServerClient();
  const [{data:bank},{data:tables}]=await Promise.all([
    db.from("storefront_bank_transfer").select("bank_name,bank_bin,account_number,account_holder,qr_path,config_version").maybeSingle(),
    db.from("storefront_tables").select("id,name").order("name"),
  ]);
  const qrUrl=bank?.qr_path?db.storage.from("payment-qr").getPublicUrl(bank.qr_path).data.publicUrl:null;
  const bankTransfer=bank&&qrUrl?{bankName:bank.bank_name,bankBin:bank.bank_bin,accountNumber:bank.account_number,accountHolder:bank.account_holder,qrUrl,configVersion:bank.config_version}:null;
  return <Storefront bankTransfer={bankTransfer} tables={tables??[]} />;
}