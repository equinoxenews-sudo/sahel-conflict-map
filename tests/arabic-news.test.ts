import assert from "node:assert/strict";
import { test } from "node:test";
import { containsArabic, matchesArabicZone } from "../lib/arabicNews";

test("le titre réel de Sky News Arabia sur Gao est reconnu pour l'Afrique", () => {
  assert.ok(matchesArabicZone("أنباء عن هجوم على قاعدة روسية في غاو شمال مالي", "afrique"));
});

test("« مالي » : lieu ou petit mot collé acceptés, adjectif « financier » refusé", () => {
  assert.ok(matchesArabicZone("اشتباكات في مالي", "afrique"));
  assert.ok(matchesArabicZone("هجوم بمالي", "afrique"));
  assert.ok(matchesArabicZone("مالي: الجيش يعلن مقتل مسلحين", "afrique"));
  assert.equal(matchesArabicZone("البنك المركزي الفرنسي يخفض توقعات النمو", "afrique"), false);
  assert.equal(matchesArabicZone("الاستقرار المالي في أوروبا", "afrique"), false);
  assert.equal(matchesArabicZone("تقديم دعم مالي للشركات", "afrique"), false);
});

test("pays à article défini : « بالنيجر » et « للسودان » reconnus", () => {
  assert.ok(matchesArabicZone("انقلاب بالنيجر", "afrique"));
  assert.ok(matchesArabicZone("مساعدات للسودان", "afrique"));
});

test("zone Moyen-Orient, titre sans arabe ou zone inconnue", () => {
  assert.ok(matchesArabicZone("غارات جديدة على غزة", "moyen-orient"));
  assert.equal(matchesArabicZone("Mali attack", "afrique"), false);
  assert.equal(matchesArabicZone("غارات جديدة على غزة", "europe"), false);
  assert.equal(containsArabic("Mali"), false);
  assert.equal(containsArabic("هجوم"), true);
});
