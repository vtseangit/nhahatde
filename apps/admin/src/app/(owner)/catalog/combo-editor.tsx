"use client";

import { useState } from "react";
import { saveComboConfiguration } from "../actions";

type Variant={id:string;name:string;price_vnd:number|string;product_name:string};
type Component={variant_id:string;quantity:number};
type Row=Component&{key:string};

export default function ComboEditor({productId,price,active,components,variants}:{productId:string;price:number|string|null;active:boolean;components:Component[];variants:Variant[]}){
  const [rows,setRows]=useState<Row[]>(components.map((row,index)=>({...row,key:productId+"-"+index})));
  const add=()=>setRows(current=>[...current,{key:productId+"-"+crypto.randomUUID(),variant_id:"",quantity:1}]);
  const update=(index:number,patch:Partial<Row>)=>setRows(current=>current.map((row,i)=>i===index?{...row,...patch}:row));
  const remove=(index:number)=>setRows(current=>current.filter((_,i)=>i!==index));
  const validItems=rows.filter(row=>row.variant_id).map(({variant_id,quantity})=>({variant_id,quantity}));
  return <form action={saveComboConfiguration} className="stack-form">
    <input type="hidden" name="product" value={productId}/>
    <label>Giá combo (VND; để trống nếu chưa được xác nhận)<input name="price" type="number" min="0" step="1" defaultValue={price??""}/></label>
    <input type="hidden" name="items" value={JSON.stringify(validItems)}/>
    {rows.map((row,index)=><div className="form-row" key={row.key}>
      <label>Món thành phần<select value={row.variant_id} onChange={event=>update(index,{variant_id:event.target.value})}><option value="">Chọn phiên bản</option>{variants.map(variant=><option key={variant.id} value={variant.id}>{variant.product_name} · {variant.name}</option>)}</select></label>
      <label>Số lượng<input type="number" min="1" max="20" value={row.quantity} onChange={event=>update(index,{quantity:Math.max(1,Math.min(20,Number(event.target.value)||1))})}/></label>
      <button className="button secondary tiny" type="button" onClick={()=>remove(index)}>Bỏ món</button>
    </div>)}
    <button className="button secondary tiny" type="button" disabled={rows.length>=30} onClick={add}>Thêm thành phần</button>
    <label className="toggle-row"><input name="active" type="checkbox" defaultChecked={active}/><span>Cho phép bán combo sau khi lưu</span></label>
    <button className="button primary">Lưu combo</button>
    {active&&<small>Giữ giá và thành phần đã xác nhận trước khi duy trì trạng thái đang bán.</small>}
    {!variants.length&&<p className="fine-print">Cần sản phẩm phiên bản hoạt động trước khi thêm thành phần.</p>}
  </form>;
}
