"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Palette,
  Type,
  LayoutGrid,
  Percent,
  ShieldCheck,
  Tag,
  AlertTriangle,
} from "lucide-react";

export default function DesignGuidePage() {
  const [selectedDiscount, setSelectedDiscount] = useState<number>(30);
  const [demoPrice] = useState<number>(48500);

  const discountedPrice = Math.round(demoPrice * (1 - selectedDiscount / 100));
  const vatPrice = Math.round(demoPrice * 1.07);
  const discountedVatPrice = Math.round(discountedPrice * 1.07);

  const colors = [
    { name: "--brand", hex: "#0c7255", desc: "สีหลักของแบรนด์ (Primary Button / High Emphasis)" },
    { name: "--brand-strong", hex: "#095a43", desc: "สถานะ Hover / Active ของปุ่มหลัก" },
    { name: "--brand-dark", hex: "#0b3b31", desc: "สีพื้นหลัง Header Bar และ Theme-color" },
    { name: "--brand-soft", hex: "#e8f5ef", desc: "พื้นหลัง Badge และไฮไลต์ข้อความ" },
    { name: "--accent", hex: "#d8a85d", desc: "สีทองเหลือง (Brass Gold) เส้นประดับและไฮไลต์" },
    { name: "--accent-soft", hex: "#fdf8ef", desc: "พื้นหลังสีทองอ่อนสำหรับคำเตือน/แบรนด์" },
    { name: "--success", hex: "#087443", desc: "สถานะ In-Stock และ Online" },
    { name: "--success-soft", hex: "#eaf8f0", desc: "พื้นหลังสถานะ Success" },
    { name: "--danger", hex: "#b42318", desc: "สถานะ Out of stock / Error / ส่วนลด" },
    { name: "--danger-soft", hex: "#fff0ee", desc: "พื้นหลังสถานะ Danger" },
    { name: "--warning", hex: "#9a6700", desc: "สถานะ Warning / แบรนด์เน้น" },
    { name: "--warning-soft", hex: "#fff7df", desc: "พื้นหลังสถานะ Warning" },
  ];

  return (
    <div className="min-h-screen py-10 px-4 sm:px-8 max-w-6xl mx-auto">
      {/* Top Header Card */}
      <header
        style={{
          boxShadow: "var(--shadow)",
          borderRadius: "var(--radius-xl)",
        }}
        className="bg-white border border-[#dce5e1] p-6 sm:p-8 mb-8 flex flex-col md:flex-row md:items-center justify-between gap-6"
      >
        <div>
          <div className="eyebrow mb-2">Sevenfive Official CI Guidelines</div>
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo/CI_logo_75_2026-01.avif" alt="Sevenfive Logo" className="h-11 sm:h-12 w-auto object-contain" />
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0b3b31] tracking-tight">
              Sevenfive Design System
            </h1>
          </div>
          <p className="text-sm text-[#66756f] mt-1.5">
            คู่มือการออกแบบและ UI Component Library สำหรับระบบค้นหาสินค้า Sevenfive Product Finder
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[14px] bg-[#0c7255] hover:bg-[#095a43] text-white font-bold text-sm transition-all shadow-xs self-start md:self-center"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>กลับไปหน้าค้นหาสินค้า</span>
        </Link>
      </header>

      {/* 1. Color Tokens Section */}
      <section
        style={{
          boxShadow: "var(--shadow)",
          borderRadius: "var(--radius-xl)",
        }}
        className="bg-white border border-[#dce5e1] p-6 sm:p-8 mb-8"
      >
        <div className="flex items-center gap-2 mb-2">
          <Palette className="w-5 h-5 text-[#0c7255]" />
          <h2 className="text-xl font-bold text-[#0b3b31]">Color Palette &amp; Design Tokens</h2>
        </div>
        <p className="text-xs text-[#66756f] mb-6">
          ชุดสีทางการตามเอกสาร DESIGN_SYSTEM.md กำหนดไว้ใน CSS Variables
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {colors.map((c) => (
            <div
              key={c.name}
              className="border border-[#dce5e1] rounded-[16px] overflow-hidden bg-white shadow-2xs hover:shadow-xs transition-shadow"
            >
              <div
                style={{ backgroundColor: c.hex }}
                className="h-16 w-full border-b border-[#dce5e1]"
              />
              <div className="p-3">
                <div className="font-mono text-xs font-bold text-[#13231e]">{c.name}</div>
                <div className="font-mono text-[11px] text-[#66756f] font-semibold mt-0.5">
                  {c.hex}
                </div>
                <div className="text-[10px] text-[#66756f] mt-1.5 line-clamp-2 leading-relaxed">
                  {c.desc}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Typography Section */}
      <section
        style={{
          boxShadow: "var(--shadow)",
          borderRadius: "var(--radius-xl)",
        }}
        className="bg-white border border-[#dce5e1] p-6 sm:p-8 mb-8"
      >
        <div className="flex items-center gap-2 mb-2">
          <Type className="w-5 h-5 text-[#0c7255]" />
          <h2 className="text-xl font-bold text-[#0b3b31]">Typography &amp; Scale</h2>
        </div>
        <p className="text-xs text-[#66756f] mb-6">
          ใช้ฟอนต์ &quot;Plus Jakarta Sans&quot; สำหรับตัวเลขและภาษาอังกฤษ และ &quot;Noto Sans Thai&quot; สำหรับภาษาไทย
        </p>

        <div className="space-y-6">
          <div className="pb-4 border-b border-[#dce5e1]">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#66756f]">
              Page Title / H1 (Plus Jakarta Sans + Noto Sans Thai 800)
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0b3b31] mt-1">
              ระบบค้นหาสินค้าและสต็อกสินค้า Sevenfive Commercial Kitchen
            </h1>
          </div>

          <div className="pb-4 border-b border-[#dce5e1]">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#66756f]">
              Hero Price Display (Extra-bold 800)
            </span>
            <div className="text-3xl sm:text-4xl font-extrabold font-mono text-[#0c7255] mt-1 flex items-baseline gap-2">
              <span>฿ 48,500</span>
              <span className="text-xs text-[#66756f] font-normal font-sans">(รวม VAT 7%)</span>
            </div>
          </div>

          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#66756f]">
              Body Text &amp; Technical Descriptions (Regular 400 / Medium 500)
            </span>
            <p className="text-sm text-[#13231e] leading-relaxed mt-1 max-w-2xl">
              ค้นหาข้อมูลอุปกรณ์ครัวเชิงพาณิชย์ อะไหล่ และโมเดลสินค้าได้ภายใน 200ms ด้วย Trigram GIN Search Index
              บน PostgreSQL Supabase รองรับการตรวจสอบสต็อก 5 คลังสาขา (NI, SH, PK, SM, 04)
            </p>
          </div>
        </div>
      </section>

      {/* 3. Interactive Quick Discount & Pricing Showcase */}
      <section
        style={{
          boxShadow: "var(--shadow)",
          borderRadius: "var(--radius-xl)",
        }}
        className="bg-white border border-[#dce5e1] p-6 sm:p-8 mb-8"
      >
        <div className="flex items-center gap-2 mb-2">
          <Percent className="w-5 h-5 text-[#d8a85d]" />
          <h2 className="text-xl font-bold text-[#0b3b31]">
            Interactive Quick Discount &amp; Calculator Demo
          </h2>
        </div>
        <p className="text-xs text-[#66756f] mb-6">
          ทดลองเลือกปุ่มส่วนลดด่วน เพื่อดูการคำนวณราคาสุทธิ (ก่อน VAT และ รวม VAT 7%) แบบเรียลไทม์
        </p>

        {/* Discount Buttons */}
        <div className="flex items-center gap-2 flex-wrap mb-6">
          <span className="text-xs font-bold text-[#0b3b31]">เลือกส่วนลด:</span>
          {[0, 20, 25, 30, 35, 40, 50].map((rate) => (
            <button
              key={rate}
              type="button"
              onClick={() => setSelectedDiscount(rate)}
              className={`quick-discount-btn ${selectedDiscount === rate ? "active" : ""}`}
            >
              {rate === 0 ? "ราคาปกติ (0%)" : `ลด ${rate}%`}
            </button>
          ))}
        </div>

        {/* Demo Result Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-[16px] bg-[#f7f9f8] border border-[#dce5e1]">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#66756f]">
              <Tag className="w-3.5 h-3.5" />
              <span>ราคาป้าย (ก่อน VAT)</span>
            </div>
            <div className="text-xl font-extrabold font-mono text-[#13231e] mt-1.5">
              ฿{demoPrice.toLocaleString()}
            </div>
            <div className="text-[11px] text-[#66756f] mt-1">
              รวม VAT: ฿{vatPrice.toLocaleString()}
            </div>
          </div>

          <div className="p-4 rounded-[16px] bg-linear-to-br from-[#0c7255]/10 to-[#0c7255]/2 border border-[#0c7255]/30">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0c7255]">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>ราคาหลังหักส่วนลด (-{selectedDiscount}%)</span>
            </div>
            <div className="text-xl font-extrabold font-mono text-[#0c7255] mt-1.5">
              ฿{discountedPrice.toLocaleString()}
            </div>
            <div className="text-[11px] text-[#087443] font-bold mt-1">
              รวม VAT: ฿{discountedVatPrice.toLocaleString()}
            </div>
          </div>

          <div className="p-4 rounded-[16px] bg-[#fff0ee] border border-[#b42318]/25">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#b42318]">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>ประหยัดได้ทั้งหมด</span>
            </div>
            <div className="text-xl font-extrabold font-mono text-[#b42318] mt-1.5">
              -฿{(demoPrice - discountedPrice).toLocaleString()}
            </div>
            <div className="text-[11px] text-[#b42318]/80 font-medium mt-1">
              ประหยัดรวม VAT: -฿{(vatPrice - discountedVatPrice).toLocaleString()}
            </div>
          </div>
        </div>
      </section>

      {/* 4. Warehouse Branch Chips Showcase */}
      <section
        style={{
          boxShadow: "var(--shadow)",
          borderRadius: "var(--radius-xl)",
        }}
        className="bg-white border border-[#dce5e1] p-6 sm:p-8"
      >
        <div className="flex items-center gap-2 mb-2">
          <LayoutGrid className="w-5 h-5 text-[#0c7255]" />
          <h2 className="text-xl font-bold text-[#0b3b31]">
            Warehouse Stock Chips (5 สาขาคลังสินค้า)
          </h2>
        </div>
        <p className="text-xs text-[#66756f] mb-6">
          ชิปแสดงจำนวนสินค้าคงเหลือแยกตามสาขา พร้อมสถานะสี In-Stock และ Out of Stock
        </p>

        <div className="grid grid-cols-5 gap-3 max-w-xl">
          {[
            { code: "NI", name: "Nakhon In", qty: 14, inStock: true },
            { code: "SH", name: "Showroom", qty: 3, inStock: true },
            { code: "PK", name: "Phuket", qty: 0, inStock: false },
            { code: "SM", name: "Samui", qty: 2, inStock: true },
            { code: "04", name: "Imperfect", qty: 0, inStock: false },
          ].map((item) => (
            <div
              key={item.code}
              className={`p-3 rounded-[14px] text-center border transition-all ${
                item.inStock
                  ? "bg-[#eaf8f0] border-[#087443]/30 text-[#087443] shadow-2xs"
                  : "bg-[#f7f9f8] border-[#dce5e1] text-[#66756f]/50"
              }`}
            >
              <div className="text-xs font-bold">{item.code}</div>
              <div className="text-[10px] text-[#66756f]">{item.name}</div>
              <div className="text-lg font-mono font-extrabold mt-1">
                {item.inStock ? item.qty : "-"}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
