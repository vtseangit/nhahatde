import type { ReactNode } from "react";
export function PageHeading({eyebrow,title,description}:{eyebrow:string;title:string;description:string}){return <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="muted">{description}</p></div></div>;}
export function ErrorNotice({message}:{message?:string}){return message?<div className="notice error" role="alert">{message}</div>:null;}
export function EmptyState({title,detail}:{title:string;detail:string}){return <div className="empty-state"><span>◌</span><h3>{title}</h3><p>{detail}</p></div>;}
export function StatCard({label,value,sub,icon}:{label:string;value:string;sub:string;icon:string}){return <article className="stat-card"><div className="stat-top"><span>{label}</span><b>{icon}</b></div><strong>{value}</strong><small>{sub}</small></article>;}
export function Panel({title,detail,children}:{title:string;detail?:string;children:ReactNode}){return <section className="panel"><div className="panel-heading"><div><h2>{title}</h2>{detail&&<p>{detail}</p>}</div></div>{children}</section>;}
export function formatVnd(value:number|bigint|null|undefined){return new Intl.NumberFormat("vi-VN").format(Number(value??0))+" ₫";}
export function dateTime(value:string){return new Intl.DateTimeFormat("vi-VN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Ho_Chi_Minh"}).format(new Date(value));}
export function statusLabel(status:string){return ({draft:"Nháp",placed:"Mới đặt",accepted:"Đã xác nhận",preparing:"Đang chuẩn bị",ready:"Sẵn sàng",completed:"Hoàn thành",cancelled:"Đã hủy",open:"Đang mở",closing:"Đang đóng",closed:"Đã đóng",pending:"Chờ xử lý",captured:"Đã thu tiền",failed:"Thất bại"} as Record<string,string>)[status]??status;}
export function movementLabel(type:string){return ({receipt:"Nhập kho",adjustment:"Điều chỉnh",waste:"Hủy hao",return:"Trả hàng",reversal:"Đảo bút toán",sale_consumption:"Xuất dùng bán hàng"} as Record<string,string>)[type]??type;}
