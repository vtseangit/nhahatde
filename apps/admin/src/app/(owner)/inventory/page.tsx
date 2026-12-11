import { getStoreOwnerClient } from "@nha-hat-de/shared/supabase/auth";
import { postInventoryMovement,createIngredient,saveLowStockThreshold,saveUnitConversion } from "../actions";
import { EmptyState,ErrorNotice,PageHeading,Panel,formatVnd,dateTime,movementLabel } from "../components";
import RecipeForm from "./recipe-form";

export default async function InventoryPage({searchParams}:{searchParams:Promise<{error?:string}>}) {
  const {error}=await searchParams;
  const db=await getStoreOwnerClient();
  const [{data:ings,error:ie},{data:rows,error:le},{data:variants,error:ve},{data:recipes,error:re}]=await Promise.all([
    db.from("ingredients").select("id,name,base_unit,is_active,low_stock_threshold_base").order("name"),
    db.from("inventory_ledger").select("id,ingredient_id,movement_type,quantity,unit,unit_cost_vnd,occurred_at,source_type,ingredients(name)").order("occurred_at",{ascending:false}).limit(100),
    db.from("product_variants").select("id,name,is_active,products(name,is_active)").order("name"),
    db.from("recipes").select("id,product_variant_id,version,recipe_items(ingredient_id,quantity,unit)").eq("is_active",true).not("product_variant_id","is",null).order("version",{ascending:false}),
  ]);
  const activeRecipeByVariant=new Map<string,NonNullable<typeof recipes>[number]>();
  for(const recipe of recipes??[]) if(recipe.product_variant_id&&!activeRecipeByVariant.has(recipe.product_variant_id)) activeRecipeByVariant.set(recipe.product_variant_id,recipe);

  // Supabase caps each response; page through the full immutable ledger for balances.
  const balances=new Map<string,number>();
  const reserved=new Map<string,number>();
  let balanceError: string | null=null;
  let reservationError: string | null=null;
  const pageSize=1000;
  for(let from=0;;from+=pageSize) {
    const {data,error}=await db.from("inventory_ledger").select("ingredient_id,quantity_base").order("id").range(from,from+pageSize-1);
    if(error) { balanceError="Không tính được tồn kho từ toàn bộ sổ giao dịch."; break; }
    for(const row of data??[]) balances.set(row.ingredient_id,(balances.get(row.ingredient_id)??0)+Number(row.quantity_base??0));
    if(!data||data.length<pageSize) break;
  }
  for(let from=0;;from+=pageSize) {
    const {data,error}=await db.from("order_stock_reservations").select("ingredient_id,quantity_base").is("released_at",null).order("id").range(from,from+pageSize-1);
    if(error) { reservationError="Không tính được toàn bộ lượng tồn đang giữ."; break; }
    for(const row of data??[]) reserved.set(row.ingredient_id,(reserved.get(row.ingredient_id)??0)+Number(row.quantity_base??0));
    if(!data||data.length<pageSize) break;
  }

  return <>
    <PageHeading eyebrow="SỔ KHO BẤT BIẾN" title="Kho nguyên liệu" description="Tồn khả dụng = tổng ledger; không ghi đè số lượng."/>
    <ErrorNotice message={error}/>
    <div className="split-grid">
      <Panel title="Thêm nguyên liệu" detail="Tên và đơn vị do Owner nhập">
        <form action={createIngredient} className="form-row"><label>Tên<input name="name" required/></label><label>Đơn vị cơ sở<input name="unit" required/></label><button className="button primary">Thêm</button></form>
        {!ie&&ings?.map(ingredient=><details key={ingredient.id}><summary>{ingredient.name} · đơn vị cơ sở: {ingredient.base_unit}</summary><form action={saveUnitConversion} className="form-row"><input type="hidden" name="ingredient" value={ingredient.id}/><label>Đơn vị quy đổi<input name="unit" maxLength={32} placeholder="Ví dụ: kg" required/></label><label>Số đơn vị cơ sở trên 1<input name="factor" type="number" min="0.00000001" step="any" required/></label><button className="button tiny">Lưu quy đổi</button></form></details>)}
      </Panel>
      <Panel title="Ghi giao dịch kho" detail="RPC idempotent post_inventory_movement">
        <form action={postInventoryMovement} className="stack-form">
          <label>Nguyên liệu<select name="ingredient" required>{ings?.map(i=><option key={i.id} value={i.id}>{i.name} ({i.base_unit})</option>)}</select></label>
          <div className="form-row"><label>Loại<select name="type">{["receipt","adjustment","waste","return"].map(t=><option key={t} value={t}>{movementLabel(t)}</option>)}</select></label><label>Số lượng có dấu<input name="quantity" type="number" step="0.000001" required/></label></div>
          <div className="form-row"><label>Đơn vị<input name="unit" required/></label><label>Đơn giá vốn VND<input name="cost" type="number" min="0" step="1" required/></label></div>
          <label>Ghi chú<input name="note"/></label><button className="button primary" disabled={!ings?.length}>Ghi vào sổ kho</button>
        </form>
        {!ings?.length&&<p className="fine-print">Chưa có nguyên liệu; module chưa tạo nguyên liệu.</p>}
      </Panel>
      <Panel title="Tồn hiện tại" detail="Tồn khả dụng trừ đơn đang được giữ; ngưỡng do Owner cấu hình">
        {balanceError?<p className="notice error">{balanceError}</p>:reservationError?<p className="notice error">Không thể xác định tồn đã giữ cho đơn hàng.</p>:ie?<p className="notice error">Không đọc được nguyên liệu.</p>:!ings?.length?<EmptyState title="Chưa có nguyên liệu" detail="Schema chưa có ngưỡng cảnh báo tồn."/>:<div className="simple-list">{ings.map(i=>{const available=(balances.get(i.id)??0)-(reserved.get(i.id)??0),threshold=i.low_stock_threshold_base;return <div key={i.id}><div><b>{i.name}</b><small>{available.toLocaleString("vi-VN")} {i.base_unit} khả dụng{threshold==null?" · chưa đặt ngưỡng":available<=Number(threshold)?" · sắp hết":""}</small></div><form action={saveLowStockThreshold} className="inline-form"><input type="hidden" name="ingredient" value={i.id}/><label>Ngưỡng ({i.base_unit})<input name="threshold" type="number" min="0.000001" step="any" defaultValue={threshold??""} aria-label={"Ngưỡng tồn "+i.name}/></label><button className="button tiny">Lưu ngưỡng</button></form></div>})}</div>}
      </Panel>
    </div>
    <Panel title="Công thức và định mức" detail="Lưu phiên bản mới theo từng size; đơn hàng chỉ nhận món có công thức và đơn vị quy đổi hợp lệ">
      {ve||re?<p className="notice error">Không tải được danh sách món/công thức.</p>:!variants?.length?<EmptyState title="Chưa có phiên bản món" detail="Tạo sản phẩm và phiên bản trong mục Thực đơn trước."/>:<div className="product-grid">{variants.map(variant=>{
        const recipe=activeRecipeByVariant.get(variant.id);
        const productName=variant.products?.[0]?.name??"Sản phẩm";
        return <article className="product-card" key={variant.id}>
          <div className="product-card-top"><h3>{productName} · {variant.name}</h3><span className={`status-pill ${recipe?"active":"paused"}`}>{recipe?`Công thức v${recipe.version}`:"Chưa có công thức"}</span></div>
          {recipe&&<div className="simple-list">{recipe.recipe_items.map(item=><div key={item.ingredient_id}><b>{ings?.find(ingredient=>ingredient.id===item.ingredient_id)?.name??"Nguyên liệu"}</b><span>{Number(item.quantity).toLocaleString("vi-VN")} {item.unit}</span></div>)}</div>}
          {!ings?.length?<p className="fine-print">Tạo nguyên liệu trước khi nhập công thức.</p>:<RecipeForm variantId={variant.id} ingredients={ings??[]} initialItems={recipe?.recipe_items.map(item=>({ingredient_id:item.ingredient_id,quantity:Number(item.quantity),unit:item.unit}))??[]}/>}
        </article>;
      })}</div>}
    </Panel>
    <Panel title="Giao dịch kho gần đây" detail="100 giao dịch mới nhất">
      {le?<p className="notice error">Không đọc được ledger.</p>:!rows?.length?<EmptyState title="Chưa có giao dịch" detail="Sẽ hiển thị khi RPC ghi thành công."/>:<div className="table-scroll"><table><thead><tr><th>Thời gian</th><th>Nguyên liệu</th><th>Loại</th><th>Số lượng</th><th>Đơn giá vốn</th><th>Nguồn</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{dateTime(r.occurred_at)}</td><td>{r.ingredients?.[0]?.name??"—"}</td><td>{movementLabel(r.movement_type)}</td><td>{Number(r.quantity).toLocaleString("vi-VN")} {r.unit}</td><td>{r.unit_cost_vnd==null?"Chưa ghi":formatVnd(r.unit_cost_vnd)}</td><td>{r.source_type}</td></tr>)}</tbody></table></div>}
    </Panel>
  </>;
}
