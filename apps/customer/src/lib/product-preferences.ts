import type { CatalogProduct } from "./catalog";

export type PreparationKind = "sugar" | "spice" | "default";

export type PreparationConfig = {
  kind: PreparationKind;
  label: string;
  choices: string[];
  defaultChoice: string;
};

function normalize(value: string) {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function getPreparationConfig(categoryName: string, productName: string): PreparationConfig {
  const category = normalize(categoryName);
  const product = normalize(productName);
  if (product.includes("mi cay") || category.includes("mi cay")) {
    const choices = Array.from({ length: 7 }, (_, index) => `Cấp ${index + 1}`);
    return { kind: "spice", label: "Cấp cay", choices, defaultChoice: choices[0] };
  }
  if (
    /(^| )(do uong|nuoc uong|thuc uong|tra|ca phe|cafe|sinh to)( |$)/.test(category) ||
    /(^| )(nuoc|tra|sua|cafe|ca phe|soda|cacao|matcha|sinh to)( |$)/.test(product)
  ) {
    return { kind: "sugar", label: "Đường", choices: ["Không đường", "Ít đường", "Có đường"], defaultChoice: "Có đường" };
  }
  return { kind: "default", label: "Tùy chọn", choices: ["Mặc định"], defaultChoice: "Mặc định" };
}

export function getCategoryName(product: CatalogProduct, categories: { id: string; name: string }[]) {
  return categories.find((category) => category.id === product.categoryId)?.name ?? "";
}
