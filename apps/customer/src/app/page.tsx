import Storefront from "@/components/storefront";
import { createSupabaseServerClient } from "@nha-hat-de/shared/supabase/server";

export const instant = false;

export default async function Home() {
  const db=await createSupabaseServerClient();
  const {data}=await db.from("storefront_bank_transfer").select("bank_name,bank_bin,account_number,account_holder,qr_path,config_version").maybeSingle();
  const qrUrl=data?.qr_path?db.storage.from("payment-qr").getPublicUrl(data.qr_path).data.publicUrl:null;
  const bankTransfer=data&&qrUrl?{bankName:data.bank_name,bankBin:data.bank_bin,accountNumber:data.account_number,accountHolder:data.account_holder,qrUrl,configVersion:data.config_version}:null;
  return <Storefront bankTransfer={bankTransfer} />;
}
