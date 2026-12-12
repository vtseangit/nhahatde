"use client";

import { useEffect, useState } from "react";
import Image from "next/image";

export default function ProductImageInput({ initialPreview }: { initialPreview?: string | null }) {
  const [preview, setPreview] = useState(initialPreview ?? null);

  useEffect(() => () => {
    if (preview?.startsWith("blob:")) URL.revokeObjectURL(preview);
  }, [preview]);

  return (
    <div className="catalog-image-picker">
      <div className="catalog-image-preview">
        {preview ? <Image src={preview} alt="Xem trước ảnh món" width={180} height={180} unoptimized /> : <span>Ảnh món ăn</span>}
      </div>
      <label className="catalog-image-control">
        Ảnh món (tối đa 5 MB)
        <input
          name="image"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (!file) return;
            setPreview(URL.createObjectURL(file));
          }}
        />
      </label>
    </div>
  );
}
