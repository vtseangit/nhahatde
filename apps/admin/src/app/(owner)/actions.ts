"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getStoreOwnerAccess, ownerAccessRedirectPath } from "@nha-hat-de/shared/supabase/auth";
import { createSupabaseServerClient } from "@nha-hat-de/shared/supabase/server";
import sharp from "sharp";
import { slugFromName } from "@/lib/catalog-slug";
import { decodeVietQrImage } from "@/lib/vietqr";
async function ownerClient(){const a=await getStoreOwnerAccess();if(a.status!=="owner")redirect(ownerAccessRedirectPath(a));return createSupabaseServerClient();}
function v(f:FormData,k:string){return String(f.get(k)??"").trim();}
function done(path:string,error?:string):never{if(error)redirect(`${path}?error=${encodeURIComponent(error)}`);revalidatePath(path);redirect(`${path}?saved=ok&toast=${Date.now().toString(36)}`);}
async function comboPublishIssue(db:Awaited<ReturnType<typeof createSupabaseServerClient>>,price:number|null,items:readonly {variant_id:string;quantity:number}[]){
 if(price===null||price<=0)return "Nhập giá combo lớn hơn 0 trước khi mở bán.";
 if(items.length===0)return "Combo chưa có món thành phần. Mở “Thành phần combo” và thêm ít nhất một món đang bán.";
 const {data:variants,error:variantError}=await db.from("product_variants").select("id,product_id,is_active").in("id",items.map(item=>item.variant_id));
 if(variantError)return "Không xác minh được món thành phần. Tải lại thực đơn rồi thử lại.";
 if(!variants||variants.length!==items.length)return "Có phiên bản thành phần không còn tồn tại. Cập nhật lại thành phần combo.";
 if(variants.some(variant=>!variant.is_active))return "Có phiên bản thành phần đang tắt. Bật phiên bản đó hoặc thay bằng món khác.";
 const {data:products,error:productError}=await db.from("products").select("id,name,is_active,is_combo").in("id",variants.map(variant=>variant.product_id));
 if(productError)return "Không xác minh được trạng thái món thành phần. Tải lại thực đơn rồi thử lại.";
 const productById=new Map((products??[]).map(product=>[product.id,product]));
 if(variants.some(variant=>productById.get(variant.product_id)?.is_combo))return "Combo chỉ có thể chứa món thường, không thể lồng combo vào combo khác.";
 const hidden=[...new Set(variants.flatMap(variant=>{const product=productById.get(variant.product_id);return product&&!product.is_active?[product.name]:[]}))];
 if(hidden.length)return `Mở bán món thành phần trước: ${hidden.join(", ")}.`;
 return null;
}
function comboSaveError(error:{code?:string;message?:string}|null,active:boolean){
 if(!error)return undefined;
 const message=error.message?.toLowerCase()??"";
 if(error.code==="PGRST202"||error.code==="42883"||message.includes("schema cache")||message.includes("could not find the function")||message.includes("configured component recipe"))return "Backend chưa có cập nhật combo mới. Cần áp dụng migration 20261212000600_manual_combo_sellability.sql rồi thử lại.";
 if(error.code==="42501"||message.includes("owner required"))return "Tài khoản hiện tại chưa có quyền Owner để sửa combo.";
 if(message.includes("publishing requires"))return "Để mở bán, combo cần giá lớn hơn 0 và ít nhất một món thành phần.";
 if(message.includes("active non-combo variant"))return "Mỗi món trong combo phải đang mở bán và không được là combo khác.";
 if(message.includes("combo not found"))return "Không tìm thấy cấu hình combo trong dữ liệu. Tải lại thực đơn rồi thử lại.";
 return active?`Backend từ chối mở bán combo (mã ${error.code??"không xác định"}). Kiểm tra migration và dữ liệu thành phần.`:`Backend từ chối lưu combo (mã ${error.code??"không xác định"}).`;
}
export async function logout(){const db=await ownerClient();await db.auth.signOut();redirect("/login");}
export async function transitionOrder(f:FormData){const db=await ownerClient(),s=v(f,"status"),note=v(f,"note");if(!["accepted","preparing","ready","completed","cancelled"].includes(s))done("/orders","Trạng thái không hợp lệ");if(s==="cancelled"&&note.length<5)done("/orders","Nhập lý do hủy đơn (ít nhất 5 ký tự) để lưu lịch sử.");const {error}=await db.rpc("transition_order",{p_order_id:v(f,"id"),p_to:s,p_note:note||null});done("/orders",error?"Backend từ chối chuyển trạng thái. Kiểm tra state machine và schema.":undefined);}
export async function confirmBankTransfer(f:FormData){const db=await ownerClient(),id=v(f,"payment_id");if(!id)done("/orders","Thiếu mã thanh toán.");const {data:payment,error:lookupError}=await db.from("payments").select("id,method,status").eq("id",id).maybeSingle();if(lookupError||!payment||payment.method!=="bank_transfer"||payment.status!=="pending")done("/orders","Chỉ xác nhận được khoản chuyển khoản đang chờ đối soát.");const {error}=await db.rpc("transition_payment",{p_payment_id:id,p_to:"captured",p_refunded_vnd:null,p_note:"Owner xác nhận đã đối soát chuyển khoản"});done("/orders",error?"Backend không xác nhận được khoản thanh toán.":undefined);}
export async function confirmCashPayment(f:FormData){const db=await ownerClient(),id=v(f,"payment_id");if(!id)done("/orders","Thiếu mã thanh toán.");const {data:payment,error:lookupError}=await db.from("payments").select("id,method,status").eq("id",id).maybeSingle();if(lookupError||!payment||payment.method!=="cash"||payment.status!=="pending")done("/orders","Chỉ xác nhận được khoản tiền mặt đang chờ thu.");const {error}=await db.rpc("transition_payment",{p_payment_id:id,p_to:"captured",p_refunded_vnd:null,p_note:"Owner xác nhận đã thu tiền mặt"});done("/orders",error?"Backend không xác nhận được khoản thanh toán.":undefined);}
export async function createPosOrder(f:FormData){const db=await ownerClient();let items:unknown;try{items=JSON.parse(v(f,"items"));}catch{done("/pos","Danh sách món không hợp lệ.");}if(!Array.isArray(items)||items.length<1||items.length>30)done("/pos","Đơn POS cần từ 1 đến 30 dòng món.");const fulfillment=v(f,"fulfillment"),method=v(f,"payment_method"),idempotency=v(f,"idempotency_key"),session=v(f,"table_session_id");if(!["pickup","dine_in"].includes(fulfillment)||!["cash","bank_transfer"].includes(method)||!/^\w{32,128}$/.test(idempotency)||(fulfillment==="dine_in"&&!session))done("/pos","Thông tin hình thức phục vụ, thanh toán hoặc bàn không hợp lệ.");const {data,error}=await db.rpc("create_pos_order",{p_items:items,p_fulfillment:fulfillment,p_payment_method:method,p_idempotency_key:idempotency,p_table_session_id:fulfillment==="dine_in"?session:null,p_note:v(f,"note")||null});if(error||!data)done("/pos","Backend không tạo được đơn. Kiểm tra trạng thái món và các migration.");revalidatePath("/orders");redirect(`/pos?order=${encodeURIComponent(String(data.order_number??""))}&total=${encodeURIComponent(String(data.total_vnd??""))}`);}
export async function transitionSession(f:FormData){const db=await ownerClient(),s=v(f,"status");if(!["closing","closed","cancelled"].includes(s))done("/tables","Trạng thái không hợp lệ");const {error}=await db.rpc("transition_table_session",{p_session_id:v(f,"id"),p_to:s,p_note:v(f,"note")||null});done("/tables",error?"Không thể chuyển phiên bàn. Có thể còn đơn chưa hoàn tất hoặc schema chưa triển khai.":undefined);}
export async function openTableSession(f:FormData){const db=await ownerClient(),ids=f.getAll("table_ids").map(String);if(!ids.length||ids.length>8)done("/tables","Chọn từ 1 đến 8 bàn.");const {error}=await db.rpc("open_table_session",{p_table_ids:ids,p_note:v(f,"note")||null});done("/tables",error?"Không mở được bàn. Có thể bàn đã có phiên mở hoặc schema chưa được triển khai.":undefined);}
export async function createDiningTable(f:FormData){const db=await ownerClient(),name=v(f,"name"),rawCapacity=v(f,"capacity"),capacity=rawCapacity===""?null:Number(rawCapacity);if(!name||name.length>80||(capacity!==null&&(!Number.isSafeInteger(capacity)||capacity<1||capacity>500)))done("/tables","Nhập tên bàn và sức chứa hợp lệ (để trống nếu chưa xác định).");const {error}=await db.from("dining_tables").insert({name,capacity,is_active:true});done("/tables",error?"Không tạo được bàn. Tên bàn có thể đã được sử dụng.":undefined);}
export async function updateDiningTable(f:FormData){const db=await ownerClient(),id=v(f,"id"),name=v(f,"name"),rawCapacity=v(f,"capacity"),capacity=rawCapacity===""?null:Number(rawCapacity),active=v(f,"active")==="true";if(!id||!name||name.length>80||(capacity!==null&&(!Number.isSafeInteger(capacity)||capacity<1||capacity>500)))done("/tables","Kiểm tra tên bàn và sức chứa.");if(!active){const {data:links,error:linkError}=await db.from("table_session_tables").select("session_id,table_sessions(status)").eq("table_id",id).is("unlinked_at",null);if(linkError)done("/tables","Không thể xác minh phiên đang dùng bàn; chưa thay đổi bàn.");if(links?.some((link)=>{const relation=link.table_sessions;const session=Array.isArray(relation)?relation[0]:relation;return session?.status==="open"||session?.status==="closing";}))done("/tables","Không thể tắt bàn khi bàn còn thuộc phiên đang hoạt động.");}const {error}=await db.from("dining_tables").update({name,capacity,is_active:active}).eq("id",id);done("/tables",error?"Không cập nhật được bàn. Tên có thể bị trùng.":undefined);}
export async function mergeTableSessions(f:FormData){const db=await ownerClient(),target=v(f,"target_session_id"),source=v(f,"source_session_id");if(!target||!source||target===source)done("/tables","Chọn hai phiên khác nhau.");const {error}=await db.rpc("merge_table_sessions",{p_target_session_id:target,p_source_session_id:source,p_note:v(f,"note")||null});done("/tables",error?"Không gộp được phiên. Kiểm tra trạng thái và đơn chưa hoàn tất.":undefined);}
export async function splitTableSession(f:FormData){const db=await ownerClient(),session=v(f,"session_id"),table=v(f,"table_id");if(!session||!table)done("/tables","Chọn phiên và bàn cần tách.");const {error}=await db.rpc("split_table_from_session",{p_session_id:session,p_table_id:table,p_note:v(f,"note")||null});done("/tables",error?"Không tách được phiên. Kiểm tra bàn liên kết và đơn chưa hoàn tất.":undefined);}
export async function moveTableSession(f:FormData){const db=await ownerClient(),from=v(f,"from_session_id"),to=v(f,"to_session_id"),table=v(f,"table_id");if(!from||!to||from===to||!table)done("/tables","Chọn bàn và hai phiên khác nhau.");const {error}=await db.rpc("move_table_between_sessions",{p_from_session_id:from,p_to_session_id:to,p_table_id:table,p_note:v(f,"note")||null});done("/tables",error?"Không chuyển được bàn. Kiểm tra trạng thái và đơn chưa hoàn tất.":undefined);}
export async function postInventoryMovement(f:FormData){const db=await ownerClient(),type=v(f,"type"),qty=Number(v(f,"quantity")),rawCost=v(f,"cost"),cost=rawCost===""?null:Number(rawCost);if((type==="receipt"||type==="return")&&qty<=0||type==="waste"&&qty>=0||!["receipt","waste","adjustment","return"].includes(type)||!Number.isFinite(qty)||qty===0||cost===null||!Number.isSafeInteger(cost)||cost<0)done("/inventory","Số lượng hoặc loại giao dịch không hợp lệ");const {error}=await db.rpc("post_inventory_movement",{p_ingredient_id:v(f,"ingredient"),p_type:type,p_quantity:qty,p_unit:v(f,"unit"),p_unit_cost_vnd:cost,p_source_type:"owner_admin",p_source_id:crypto.randomUUID(),p_idempotency_key:crypto.randomUUID(),p_reverses_id:null,p_note:v(f,"note")||null});done("/inventory",error?"Backend chưa ghi được giao dịch kho. Không có số tồn nào bị ghi đè.":undefined);}
export async function saveUnitConversion(f:FormData){const db=await ownerClient(),ingredient=v(f,"ingredient"),unit=v(f,"unit"),factor=Number(v(f,"factor"));if(!ingredient||!unit||unit.length>32||!Number.isFinite(factor)||factor<=0||factor>1e12)done("/inventory","Đơn vị và hệ số quy đổi phải hợp lệ.");const {data:row}=await db.from("ingredients").select("base_unit").eq("id",ingredient).maybeSingle();if(!row||row.base_unit===unit)done("/inventory","Đơn vị quy đổi phải khác đơn vị cơ sở.");const {error}=await db.from("ingredient_unit_conversions").upsert({ingredient_id:ingredient,unit,factor_to_base:factor});done("/inventory",error?"Không lưu được quy đổi đơn vị.":undefined);}
export async function saveRecipe(f:FormData){const db=await ownerClient(),variant=v(f,"variant"),ids=f.getAll("ingredient_id").map(String),quantities=f.getAll("quantity").map(String),units=f.getAll("unit").map(String);const items=ids.map((ingredient_id,index)=>({ingredient_id,quantity:Number(quantities[index]),unit:(units[index]??"").trim()}));if(!variant||items.length<1||items.length>50||ids.length!==quantities.length||ids.length!==units.length||items.some(item=>!item.ingredient_id||!Number.isFinite(item.quantity)||item.quantity<=0||!item.unit||item.unit.length>32)||new Set(ids).size!==ids.length)done("/inventory","Công thức cần 1–50 nguyên liệu khác nhau, số lượng dương và đơn vị hợp lệ.");const {error}=await db.rpc("save_product_recipe",{p_product_variant_id:variant,p_items:items});revalidatePath("/catalog");done("/inventory",error?"Không lưu được công thức. Kiểm tra nguyên liệu, đơn vị và migration.":undefined);}
export async function saveSettings(f:FormData){const db=await ownerClient(),name=v(f,"store_name"),timezone=v(f,"timezone"),phone=v(f,"phone"),address=v(f,"address"),start=v(f,"business_hours_start"),end=v(f,"business_hours_end"),accepting=f.get("is_accepting_orders")==="on";if(!name||!timezone||!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(end)||start===end||!/^\+?[0-9 ()-]{8,24}$/.test(phone))done("/settings","Kiểm tra tên, múi giờ, điện thoại và giờ hoạt động.");try{new Intl.DateTimeFormat("en-US",{timeZone:timezone});}catch{done("/settings","Múi giờ không hợp lệ.");}const {error}=await db.from("store_settings").upsert({id:1,store_name:name,timezone,currency:"VND",phone,address:address||null,business_hours_start:start,business_hours_end:end,is_accepting_orders:accepting,updated_at:new Date().toISOString()});done("/settings",error?"Không lưu được cài đặt. Cần migration backend mới và quyền Owner.":undefined);}
export async function saveBankTransferSettings(f:FormData){
 const db=await ownerClient(),bankName=v(f,"bank_name"),bankBin=v(f,"bank_bin"),accountNumber=v(f,"account_number"),accountHolder=v(f,"account_holder"),file=f.get("qr_image");
 if(bankName.length<2||bankName.length>100||!/^[0-9]{6}$/.test(bankBin)||!/^[0-9]{1,32}$/.test(accountNumber)||accountHolder.length<2||accountHolder.length>100)done("/settings","Kiểm tra tên ngân hàng, BIN 6 số, số tài khoản và tên chủ tài khoản.");
 if(!(file instanceof File)||file.size<1||file.size>2*1024*1024)done("/settings","Chọn ảnh QR PNG, JPEG hoặc WebP tối đa 2 MB.");
 const qrBytes=Buffer.from(await file.arrayBuffer());
 let payload:string;try{payload=await decodeVietQrImage(qrBytes,{bankBin,accountNumber});}catch(error){done("/settings",error instanceof Error?error.message:"Không đọc được mã QR.");}
 let qrFormat:string|undefined;try{qrFormat=(await sharp(qrBytes).metadata()).format;}catch{done("/settings","Không xác định được định dạng ảnh QR.");}
 if(!qrFormat||!new Set(["png","jpeg","webp"]).has(qrFormat))done("/settings","Chỉ nhận ảnh PNG, JPEG hoặc WebP.");
 const extension=qrFormat==="jpeg"?"jpg":qrFormat,contentType=qrFormat==="jpeg"?"image/jpeg":`image/${qrFormat}`;
 const path=`payment/${crypto.randomUUID()}.${extension}`,{error:uploadError}=await db.storage.from("payment-qr").upload(path,qrBytes,{contentType,upsert:false});
 if(uploadError)done("/settings","Không lưu được ảnh QR vào Supabase Storage.");
 const {error}=await db.rpc("save_bank_transfer_settings",{p_bank_name:bankName,p_bank_bin:bankBin,p_account_number:accountNumber,p_account_holder:accountHolder,p_qr_path:path,p_qr_payload:payload});
 if(error){await db.storage.from("payment-qr").remove([path]);done("/settings","Không lưu được tài khoản và QR. Kiểm tra migration/RLS.");}
 revalidatePath("/settings");revalidatePath("/");redirect(`/settings?saved=1&toast=${Date.now().toString(36)}`);
}
export async function createCategory(f:FormData){const db=await ownerClient(),name=v(f,"name"),slug=slugFromName(name);if(!name||name.length>80||!slug)done("/catalog","Nhập tên danh mục gồm chữ hoặc số để tự tạo slug.");const {error}=await db.from("categories").insert({name,slug,is_active:true});done("/catalog",error?"Không tạo được danh mục. Tên danh mục có thể đã được dùng.":undefined);}
const productImageTypes=new Set(["image/jpeg","image/png","image/webp"]);
async function prepareProductImage(value:FormDataEntryValue|null){
 if(!(value instanceof File)||value.size===0)return null;
 if(value.size>5*1024*1024||!productImageTypes.has(value.type))done("/catalog","Ảnh món phải là JPEG, PNG hoặc WebP và tối đa 5 MB.");
 try{
  const buffer=await sharp(Buffer.from(await value.arrayBuffer()),{limitInputPixels:40_000_000}).rotate().resize(1400,1400,{fit:"inside",withoutEnlargement:true}).webp({quality:82,effort:4}).toBuffer();
  if(buffer.length>2*1024*1024)done("/catalog","Ảnh sau khi tối ưu vẫn vượt quá 2 MB. Hãy chọn ảnh nhỏ hơn.");
  return buffer;
 }catch{done("/catalog","Không đọc được ảnh. Hãy chọn lại tệp JPEG, PNG hoặc WebP.");}
}
async function uploadProductImage(db:Awaited<ReturnType<typeof createSupabaseServerClient>>,productId:string,buffer:Buffer){
 const objectPath=`products/${productId}/${crypto.randomUUID()}.webp`;
 const {error}=await db.storage.from("product-images").upload(objectPath,buffer,{contentType:"image/webp",cacheControl:"31536000",upsert:false});
 if(error)return null;
 return `product-images/${objectPath}`;
}
export async function createProduct(f:FormData){
 const db=await ownerClient(),name=v(f,"name"),slug=v(f,"slug")||slugFromName(name),priceText=v(f,"price"),price=Number(priceText),image=await prepareProductImage(f.get("image"));
 if(!name||name.length>120||!slug||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)||!priceText||!Number.isSafeInteger(price)||price<0)done("/catalog","Nhập tên, slug hợp lệ và giá VND không âm.");
 const {data,error}=await db.from("products").insert({name,slug,category_id:v(f,"category")||null,is_active:false}).select("id").single();
 if(error||!data)done("/catalog","Không tạo được sản phẩm. Kiểm tra danh mục/slug và schema.");
 const {error:variantError}=await db.from("product_variants").insert({product_id:data.id,name:v(f,"variant")||"Mặc định",price_vnd:price,is_active:true,sort_order:0});
 if(variantError){await db.from("products").delete().eq("id",data.id);done("/catalog","Không tạo được phiên bản giá; sản phẩm nháp đã được dọn.");}
 if(image){
  const imagePath=await uploadProductImage(db,data.id,image);
  if(!imagePath)done("/catalog","Đã tạo món nháp nhưng chưa tải được ảnh. Kiểm tra Storage migration rồi thử lưu ảnh lại.");
  const {error:imageError}=await db.from("products").update({image_path:imagePath}).eq("id",data.id);
  if(imageError){await db.storage.from("product-images").remove([imagePath.slice("product-images/".length)]);done("/catalog","Đã tạo món nháp nhưng chưa gắn được ảnh. Hãy mở món và thử lại.");}
 }
 revalidatePath("/catalog");revalidatePath("/");redirect(`/catalog?saved=created&toast=${Date.now().toString(36)}`);
}
export async function updateProduct(f:FormData){
 const db=await ownerClient(),id=v(f,"id"),name=v(f,"name"),slug=v(f,"slug"),description=v(f,"description"),category=v(f,"category"),image=await prepareProductImage(f.get("image"));
 if(!id||!name||name.length>120||!slug||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)||description.length>2000)done("/catalog","Kiểm tra tên, slug và mô tả sản phẩm.");
 const {data:existing,error:lookupError}=await db.from("products").select("image_path").eq("id",id).maybeSingle();
 if(lookupError||!existing)done("/catalog","Không tìm thấy món cần cập nhật.");
 let imagePath:string|null=null;
 if(image){imagePath=await uploadProductImage(db,id,image);if(!imagePath)done("/catalog","Không tải được ảnh vào Storage. Kiểm tra migration và thử lại.");}
 const update={name,slug,description:description||null,category_id:category||null,...(imagePath?{image_path:imagePath}:{})};
 const {error}=await db.from("products").update(update).eq("id",id);
 if(error){if(imagePath)await db.storage.from("product-images").remove([imagePath.slice("product-images/".length)]);done("/catalog","Không cập nhật được sản phẩm. Slug có thể đã được dùng.");}
 if(imagePath&&existing?.image_path?.startsWith(`product-images/products/${id}/`))await db.storage.from("product-images").remove([existing.image_path.slice("product-images/".length)]);
 revalidatePath("/catalog");revalidatePath("/");redirect(`/catalog?saved=updated&toast=${Date.now().toString(36)}`);
}
export async function createVariant(f:FormData){const db=await ownerClient(),product=v(f,"product"),name=v(f,"name"),price=Number(v(f,"price"));if(!product||!name||name.length>80||!Number.isSafeInteger(price)||price<0)done("/catalog","Nhập tên phiên bản và giá VND hợp lệ.");const {data:rows}=await db.from("product_variants").select("sort_order").eq("product_id",product).order("sort_order",{ascending:false}).limit(1);const {error}=await db.from("product_variants").insert({product_id:product,name,price_vnd:price,is_active:true,is_available:true,sort_order:(rows?.[0]?.sort_order??-1)+1});revalidatePath("/catalog");revalidatePath("/");done("/catalog",error?"Không tạo được phiên bản; tên có thể đã tồn tại.":undefined);}
export async function createOptionGroup(f:FormData){const db=await ownerClient(),product=v(f,"product"),name=v(f,"name"),min=Number(v(f,"min")),max=Number(v(f,"max"));if(!product||!name||!Number.isInteger(min)||!Number.isInteger(max)||min<0||max<1||min>max||max>20)done("/catalog","Kiểm tra tên nhóm và giới hạn lựa chọn (0–20).");const {data:productRow}=await db.from("products").select("is_combo").eq("id",product).maybeSingle();if(!productRow||productRow.is_combo)done("/catalog","Nhóm tùy chọn chỉ gắn cho sản phẩm thường.");const {data:group,error}=await db.from("option_groups").insert({name,min_selections:min,max_selections:max,is_required:min>0,is_active:false}).select("id").single();if(error||!group)done("/catalog","Không tạo được nhóm tùy chọn.");const {error:linkError}=await db.from("product_option_groups").insert({product_id:product,option_group_id:group.id,sort_order:0});if(linkError){await db.from("option_groups").delete().eq("id",group.id);done("/catalog","Không gắn được nhóm vào sản phẩm.");}done("/catalog");}
export async function addProductOption(f:FormData){const db=await ownerClient(),product=v(f,"product"),group=v(f,"group"),name=v(f,"name"),price=Number(v(f,"price"));if(!name||!Number.isSafeInteger(price)||price<0)done("/catalog","Nhập tên lựa chọn và phụ thu VND hợp lệ.");const {data:link}=await db.from("product_option_groups").select("product_id").eq("product_id",product).eq("option_group_id",group).maybeSingle();if(!link)done("/catalog","Nhóm không thuộc sản phẩm này.");const {error}=await db.from("options").insert({option_group_id:group,name,price_delta_vnd:price,is_active:true});done("/catalog",error?"Không thêm được lựa chọn; có thể tên đã tồn tại.":undefined);}
export async function saveOptionGroup(f:FormData){const db=await ownerClient(),product=v(f,"product"),id=v(f,"group"),name=v(f,"name"),min=Number(v(f,"min")),max=Number(v(f,"max")),active=v(f,"active")==="true";if(!name||!Number.isInteger(min)||!Number.isInteger(max)||min<0||max<1||min>max||max>20)done("/catalog","Kiểm tra tên nhóm và giới hạn lựa chọn (0–20).");const {data:link}=await db.from("product_option_groups").select("product_id").eq("product_id",product).eq("option_group_id",id).maybeSingle();if(!link)done("/catalog","Nhóm không thuộc sản phẩm này.");if(active){const {count}=await db.from("options").select("id",{count:"exact",head:true}).eq("option_group_id",id).eq("is_active",true);if((count??0)<min)done("/catalog","Thêm đủ lựa chọn hoạt động trước khi bật nhóm.");}const {error}=await db.from("option_groups").update({name,min_selections:min,max_selections:max,is_required:min>0,is_active:active}).eq("id",id);done("/catalog",error?"Không lưu được nhóm tùy chọn.":undefined);}
export async function saveProductOption(f:FormData){const db=await ownerClient(),id=v(f,"option"),group=v(f,"group"),product=v(f,"product"),name=v(f,"name"),price=Number(v(f,"price")),active=v(f,"active")==="true";if(!name||!Number.isSafeInteger(price)||price<0)done("/catalog","Tên lựa chọn và phụ thu phải hợp lệ.");const {data:link}=await db.from("product_option_groups").select("product_id").eq("product_id",product).eq("option_group_id",group).maybeSingle();if(!link)done("/catalog","Nhóm không thuộc sản phẩm này.");const {error}=await db.from("options").update({name,price_delta_vnd:price,is_active:active}).eq("id",id).eq("option_group_id",group);done("/catalog",error?"Không lưu được lựa chọn.":undefined);}
export async function setProductActive(f:FormData){
 const db=await ownerClient(),id=v(f,"id"),active=v(f,"active")==="true";
 const {data:product,error:productError}=await db.from("products").select("is_combo").eq("id",id).maybeSingle();
 if(productError||!product)done("/catalog","Không tìm thấy món cần cập nhật.");
 if(product.is_combo){
  const [{data:combo},{data:items}]=await Promise.all([
   db.from("combos").select("price_vnd").eq("product_id",id).maybeSingle(),
   db.from("combo_items").select("component_variant_id,quantity").eq("combo_product_id",id).order("sort_order"),
  ]);
  if(!combo)done("/catalog","Combo chưa có cấu hình giá.");
  if(active){const issue=await comboPublishIssue(db,combo.price_vnd,(items??[]).map(item=>({variant_id:item.component_variant_id,quantity:item.quantity})));if(issue)done("/catalog",issue);}
  const {error}=await db.rpc("save_combo_configuration",{p_product_id:id,p_price_vnd:combo.price_vnd,p_items:(items??[]).map(item=>({variant_id:item.component_variant_id,quantity:item.quantity})),p_is_active:active});
  revalidatePath("/catalog");revalidatePath("/");
  done("/catalog",comboSaveError(error,active));
 }
 if(active){
  const {data:variants,error}=await db.from("product_variants").select("id").eq("product_id",id);
  if(error||!variants?.length)done("/catalog","Thêm phiên bản có giá trước khi mở bán sản phẩm.");
  const {error:variantsError}=await db.from("product_variants").update({is_active:true}).eq("product_id",id);
  if(variantsError)done("/catalog","Không thể bật các mức giá của sản phẩm.");
 }
 const {error}=await db.from("products").update({is_active:active}).eq("id",id);
 revalidatePath("/catalog");revalidatePath("/");done("/catalog",error?"Không cập nhật được trạng thái sản phẩm.":undefined);
}
export async function saveVariant(f:FormData){const db=await ownerClient(),id=v(f,"id"),product=v(f,"product"),name=v(f,"name"),price=Number(v(f,"price")),active=v(f,"active")==="true";if(!name||name.length>80||!Number.isSafeInteger(price)||price<0)done("/catalog","Tên phiên bản và giá VND phải hợp lệ.");if(!active){const {data:productRow}=await db.from("products").select("is_active").eq("id",product).maybeSingle();const {data:variants}=await db.from("product_variants").select("id").eq("product_id",product).eq("is_active",true);if(productRow?.is_active&&variants?.length===1&&variants[0].id===id){const {error}=await db.from("products").update({is_active:false}).eq("id",product);if(error)done("/catalog","Không thể tạm ẩn sản phẩm trước khi tắt phiên bản cuối.");}}const {error}=await db.from("product_variants").update({name,price_vnd:price,is_active:active}).eq("id",id).eq("product_id",product);done("/catalog",error?"Không cập nhật được phiên bản giá.":undefined);}
export async function updateVariantAvailability(f:FormData){const db=await ownerClient(),id=v(f,"id"),product=v(f,"product"),available=v(f,"available")==="true";if(!id||!product)done("/catalog","Thiếu phiên bản sản phẩm.");const {error}=await db.from("product_variants").update({is_available:available,sold_out_on:available?null:new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Ho_Chi_Minh"}).format(new Date())}).eq("id",id).eq("product_id",product);done("/catalog",error?"Không cập nhật được trạng thái còn bán.":undefined);}
export async function createIngredient(f:FormData){const db=await ownerClient(),name=v(f,"name"),unit=v(f,"unit");if(!name||!unit)done("/inventory","Tên nguyên liệu và đơn vị cơ sở là bắt buộc.");const {error}=await db.from("ingredients").insert({name,base_unit:unit,is_active:true});done("/inventory",error?"Không tạo được nguyên liệu. Kiểm tra trùng tên và schema.":undefined);}
export async function createExpense(f:FormData){const access=await getStoreOwnerAccess();if(access.status!=="owner")redirect(ownerAccessRedirectPath(access));const db=await createSupabaseServerClient(),amount=Number(v(f,"amount")),description=v(f,"description"),category=v(f,"category");if(!Number.isSafeInteger(amount)||amount<=0||!description||!category)done("/reports","Nhập mô tả, loại và số tiền VND nguyên dương.");const {error}=await db.from("expenses").insert({description,category,amount_vnd:amount,occurred_at:new Date().toISOString(),payment_method:v(f,"method")||null,note:v(f,"note")||null,created_by:access.owner.id});done("/reports",error?"Không lưu được chi phí.":undefined);}

export async function setBankTransferEnabled(f:FormData){
 const db=await ownerClient(),enabled=v(f,"enabled")==="true";
 const {error}=await db.rpc("set_bank_transfer_enabled",{p_enabled:enabled});
 revalidatePath("/settings");revalidatePath("/");
 done("/settings",error?(enabled?"Chưa thể bật chuyển khoản. Hãy lưu và xác minh QR trước.":"Không thể tắt chuyển khoản lúc này."):undefined);
}
export async function createComboDraft(f:FormData){
 const db=await ownerClient(),name=v(f,"name"),slug=v(f,"slug"),category=v(f,"category"),rawPrice=v(f,"price");
 const price=rawPrice===""?null:Number(rawPrice);
 if(!name||name.length>120||! /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)||(price!==null&&(!Number.isSafeInteger(price)||price<0)))done("/catalog","Kiểm tra tên, slug và giá combo; để trống giá nếu chưa được xác nhận.");
 const {error}=await db.rpc("create_combo_draft",{p_name:name,p_slug:slug,p_category_id:category||null,p_price_vnd:price});
 revalidatePath("/catalog");done("/catalog",error?"Không tạo được combo nháp. Kiểm tra tên, slug và migration.":undefined);
}
export async function saveComboConfiguration(f:FormData){
 const db=await ownerClient(),product=v(f,"product"),rawPrice=v(f,"price"),active=["on","true"].includes(v(f,"active"));
 let items:unknown;try{items=JSON.parse(v(f,"items"));}catch{done("/catalog","Danh sách thành phần combo không hợp lệ.");}
 const price=rawPrice===""?null:Number(rawPrice);
 if(!product||(price!==null&&(!Number.isSafeInteger(price)||price<0))||!Array.isArray(items)||items.length>30||items.some((item)=>!item||typeof item.variant_id!=="string"||!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>20)||new Set(items.map((item)=>item.variant_id)).size!==items.length)done("/catalog","Kiểm tra giá và thành phần combo; mỗi phiên bản chỉ được khai báo một lần.");
 if(active){const issue=await comboPublishIssue(db,price,items as {variant_id:string;quantity:number}[]);if(issue)done("/catalog",issue);}
 const {error}=await db.rpc("save_combo_configuration",{p_product_id:product,p_price_vnd:price,p_items:items,p_is_active:active});
 revalidatePath("/catalog");revalidatePath("/");done("/catalog",comboSaveError(error,active));
}
export async function saveComboPrice(f:FormData){
 const db=await ownerClient(),product=v(f,"product"),rawPrice=v(f,"price"),price=rawPrice===""?null:Number(rawPrice);
 if(!product||(price!==null&&(!Number.isSafeInteger(price)||price<0)))done("/catalog","Nhập giá combo VND hợp lệ.");
 const [{data:combo},{data:items}]=await Promise.all([
  db.from("combos").select("is_active").eq("product_id",product).maybeSingle(),
  db.from("combo_items").select("component_variant_id,quantity").eq("combo_product_id",product).order("sort_order"),
 ]);
 if(!combo)done("/catalog","Không tìm thấy cấu hình combo.");
 const {error}=await db.rpc("save_combo_configuration",{p_product_id:product,p_price_vnd:price,p_items:(items??[]).map(item=>({variant_id:item.component_variant_id,quantity:item.quantity})),p_is_active:combo.is_active});
 revalidatePath("/catalog");revalidatePath("/");done("/catalog",comboSaveError(error,combo.is_active));
}
export async function saveLowStockThreshold(f:FormData){
 const db=await ownerClient(),id=v(f,"ingredient"),raw=v(f,"threshold");
 const threshold=raw===""?null:Number(raw);
 if(!id||(threshold!==null&&(!Number.isFinite(threshold)||threshold<=0||threshold>1e12)))done("/inventory","Ngưỡng cảnh báo phải để trống hoặc là số dương theo đơn vị cơ sở.");
 const {error}=await db.from("ingredients").update({low_stock_threshold_base:threshold}).eq("id",id);
 revalidatePath("/inventory");done("/inventory",error?"Không lưu được ngưỡng tồn kho. Kiểm tra migration và quyền Owner.":undefined);
}
