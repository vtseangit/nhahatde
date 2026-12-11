import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { crc16Ccitt, decodeVietQrImage, validateVietQr } from "./vietqr.ts";

const tlv=(tag,value)=>tag+String(value.length).padStart(2,"0")+value;
function validPayload(bankBin="970436",accountNumber="123456789"){
 const beneficiary=tlv("00",bankBin)+tlv("01",accountNumber);
 const napas=tlv("00","A000000727")+tlv("01",beneficiary)+tlv("02","QRIBFTTA");
 const body=tlv("00","01")+tlv("01","11")+tlv("38",napas)+tlv("53","704")+tlv("58","VN")+"6304";
 return body+crc16Ccitt(body);
}

test("accepts a static VietQR with a valid CRC and exact account",()=>{
 assert.doesNotThrow(()=>validateVietQr(validPayload(),{bankBin:"970436",accountNumber:"123456789"}));
});
test("rejects a wrong bank or account",()=>{
 assert.throws(()=>validateVietQr(validPayload(),{bankBin:"970415",accountNumber:"123456789"}),/không khớp/);
 assert.throws(()=>validateVietQr(validPayload(),{bankBin:"970436",accountNumber:"987654321"}),/không khớp/);
});
test("rejects a damaged CRC",()=>{const payload=validPayload(),last=payload.at(-1);assert.throws(()=>validateVietQr(payload.slice(0,-1)+(last==="0"?"1":"0"),{bankBin:"970436",accountNumber:"123456789"}),/CRC/);});
test("rejects non-transfer or dynamic amount payloads",()=>{
 assert.throws(()=>validateVietQr(validPayload().replace("QRIBFTTA","QRIBFTTC"),{bankBin:"970436",accountNumber:"123456789"}));
 const account=tlv("00","970436")+tlv("01","123456789"),napas=tlv("00","A000000727")+tlv("01",account)+tlv("02","QRIBFTTA");
 const body=tlv("00","01")+tlv("01","11")+tlv("38",napas)+tlv("53","704")+tlv("54","10000")+tlv("58","VN")+"6304";
 assert.throws(()=>validateVietQr(body+crc16Ccitt(body),{bankBin:"970436",accountNumber:"123456789"}),/khóa số tiền/);
});
test("rejects an image without a QR code",async()=>{
 const blank=await sharp({create:{width:96,height:96,channels:3,background:"white"}}).png().toBuffer();
 await assert.rejects(()=>decodeVietQrImage(blank,{bankBin:"970436",accountNumber:"123456789"},"image/jpeg"),/không khớp kiểu/);
 await assert.rejects(()=>decodeVietQrImage(blank,{bankBin:"970436",accountNumber:"123456789"}),/Không tìm thấy hoặc không đọc được mã QR/);
});
