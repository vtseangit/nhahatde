"use client";

import { useState } from "react";
import { saveRecipe } from "../actions";

type Ingredient={id:string;name:string;base_unit:string};
type RecipeItem={ingredient_id:string;quantity:number;unit:string};

export default function RecipeForm({variantId,ingredients,initialItems}:{variantId:string;ingredients:Ingredient[];initialItems:RecipeItem[]}) {
  const [rows,setRows]=useState(()=>(initialItems.length?initialItems:[{ingredient_id:"",quantity:1,unit:""}]).map((item,index)=>({...item,key:`${variantId}-${index}`})));
  function update(index:number,patch:Partial<(typeof rows)[number]>) {setRows(current=>current.map((row,rowIndex)=>rowIndex===index?{...row,...patch}:row));}
  return <form action={saveRecipe} className="stack-form">
    <input type="hidden" name="variant" value={variantId}/>
    {rows.map((row,index)=><div className="form-row" key={row.key}>
      <label>Nguyên liệu<select name="ingredient_id" value={row.ingredient_id} required onChange={event=>{const ingredient=ingredients.find(item=>item.id===event.target.value);update(index,{ingredient_id:event.target.value,unit:ingredient?.base_unit??""});}}><option value="">Chọn nguyên liệu</option>{ingredients.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
      <label>Số lượng<input name="quantity" type="number" min="0.000001" step="0.000001" value={row.quantity} required onChange={event=>update(index,{quantity:Number(event.target.value)})}/></label>
      <label>Đơn vị<input name="unit" maxLength={32} value={row.unit} required onChange={event=>update(index,{unit:event.target.value})}/></label>
      <button type="button" className="button secondary tiny" disabled={rows.length===1} onClick={()=>setRows(current=>current.filter((_,rowIndex)=>rowIndex!==index))}>Bỏ dòng</button>
    </div>)}
    <div className="form-row"><button type="button" className="button secondary tiny" disabled={rows.length>=50} onClick={()=>setRows(current=>[...current,{key:`${variantId}-${crypto.randomUUID()}`,ingredient_id:"",quantity:1,unit:""}])}>Thêm nguyên liệu</button><button className="button primary tiny" disabled={!ingredients.length}>Lưu phiên bản công thức</button></div>
  </form>;
}
