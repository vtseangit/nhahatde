"use client";

import { useState } from "react";
import { slugFromName } from "@/lib/catalog-slug";

export default function CategoryNameInput() {
  const [name, setName] = useState("");
  const slug = slugFromName(name);

  return (
    <label>
      Tên danh mục
      <input
        name="name"
        maxLength={80}
        placeholder="Ví dụ: Đồ uống"
        value={name}
        onChange={(event) => setName(event.currentTarget.value)}
        required
      />
      <small className="catalog-slug-preview">Slug tự tạo: <b>{slug || "..."}</b></small>
    </label>
  );
}
