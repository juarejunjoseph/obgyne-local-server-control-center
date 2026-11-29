/* OB-Gyne Medicine Inventory Module v21.1.0
   Offline-first inventory, shared medication library, batch/FEFO stock,
   dispensing, physical count, quarantine, write-off, reversals, reports,
   and Google Sheet synchronization through the existing sync queue. */

const INVENTORY_VERSION = '26.12.3';
const INV_KEYS = {
  library: 'obgyne_medication_library_v1',
  batches: 'obgyne_medicine_batches_v1',
  deliveries: 'obgyne_medicine_deliveries_v1',
  dispensing: 'obgyne_medicine_dispensing_v1',
  countSessions: 'obgyne_physical_count_sessions_v1',
  countItems: 'obgyne_physical_count_items_v1',
  adjustments: 'obgyne_medicine_adjustments_v1',
  quarantine: 'obgyne_medicine_quarantine_v1',
  writeoffs: 'obgyne_medicine_writeoffs_v1',
  disposals: 'obgyne_medicine_disposals_v1',
  ledger: 'obgyne_medicine_ledger_v1',
  reversals: 'obgyne_inventory_reversals_v1',
  audit: 'obgyne_inventory_audit_log_v1',
  settings: 'obgyne_inventory_settings_v1'
};

const INV_COLLECTION_KEY = {
  MedicationLibrary: INV_KEYS.library,
  MedicineBatches: INV_KEYS.batches,
  MedicineDeliveries: INV_KEYS.deliveries,
  MedicineDispensing: INV_KEYS.dispensing,
  PhysicalCountSessions: INV_KEYS.countSessions,
  PhysicalCountItems: INV_KEYS.countItems,
  MedicineAdjustments: INV_KEYS.adjustments,
  MedicineQuarantine: INV_KEYS.quarantine,
  MedicineWriteOffs: INV_KEYS.writeoffs,
  MedicineDisposals: INV_KEYS.disposals,
  MedicineLedger: INV_KEYS.ledger,
  TransactionReversals: INV_KEYS.reversals,
  InventoryAuditLog: INV_KEYS.audit
};

const INVENTORY_RX_TIME_CHOICES = ['5 AM','6 AM','7 AM','8 AM','9 AM','10 AM','11 AM','12 NN','1 PM','2 PM','3 PM','4 PM','5 PM','6 PM','7 PM','8 PM','9 PM','10 PM','11 PM','12 MN'];

const INVENTORY_DEFAULT_SETTINGS = {
  expiryWarningDays: 90,
  blindCountDefault: false,
  recountTolerance: 1,
  approvalSeparation: false,
  defaultStorageLocation: 'Clinic Medicine Cabinet'
};

const RX_CATALOG = [
  {id:"doc-01-cyproterone-acetate-ethinylestradiol",medicineId:"MED-0101",category:"Hormonal Contraceptives",medication:"Cyproterone Acetate + Ethinylestradiol (Althea)",genericName:"Cyproterone Acetate + Ethinylestradiol",brandName:"Althea",strength:"",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:21,qty:"",sig:""},
  {id:"doc-02-cyproterone-acetate-ethinylestradiol",medicineId:"MED-0102",category:"Hormonal Contraceptives",medication:"Cyproterone Acetate + Ethinylestradiol (Diane-35)",genericName:"Cyproterone Acetate + Ethinylestradiol",brandName:"Diane-35",strength:"",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:21,qty:"",sig:""},
  {id:"doc-03-calcium-carbonate",medicineId:"MED-0103",category:"Prenatal Care & Vitamins",medication:"Calcium Carbonate",genericName:"Calcium Carbonate",brandName:"",strength:"",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-04-calcium-carbonate-calvin-plus",medicineId:"MED-0104",category:"Prenatal Care & Vitamins",medication:"Calcium Carbonate (Calvin Plus)",genericName:"Calcium Carbonate",brandName:"Calvin Plus",strength:"",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-05-calcium-carbonate-calmatrix",medicineId:"MED-0105",category:"Prenatal Care & Vitamins",medication:"Calcium Carbonate (Calmatrix)",genericName:"Calcium Carbonate",brandName:"Calmatrix",strength:"",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-06-calcium-carbonate-calvit-gold",medicineId:"MED-0106",category:"Prenatal Care & Vitamins",medication:"Calcium Carbonate (Calvit Gold)",genericName:"Calcium Carbonate",brandName:"Calvit Gold",strength:"",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-07-calcium-carbonate-calciumade",medicineId:"MED-0107",category:"Prenatal Care & Vitamins",medication:"Calcium Carbonate (Calciumade)",genericName:"Calcium Carbonate",brandName:"Calciumade",strength:"",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-08-calcium-carbonate-calciumade-prime",medicineId:"MED-0108",category:"Prenatal Care & Vitamins",medication:"Calcium Carbonate (Calciumade Prime)",genericName:"Calcium Carbonate",brandName:"Calciumade Prime",strength:"",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-09-lynestrenol-daphne",medicineId:"MED-0109",category:"Hormonal Contraceptives",medication:"Lynestrenol (Daphne)",genericName:"Lynestrenol",brandName:"Daphne",strength:"",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:28,qty:"",sig:""},
  {id:"doc-10-methyldopa",medicineId:"MED-0110",category:"Antihypertensives",medication:"Methyldopa",genericName:"Methyldopa",brandName:"",strength:"250 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-11-methyldopa-domepa",medicineId:"MED-0111",category:"Antihypertensives",medication:"Methyldopa (Domepa)",genericName:"Methyldopa",brandName:"Domepa",strength:"250 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-12-methyldopa-doparine",medicineId:"MED-0112",category:"Antihypertensives",medication:"Methyldopa (Doparine)",genericName:"Methyldopa",brandName:"Doparine",strength:"250 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-13-letrozole-mamazol",medicineId:"MED-0113",category:"Fertility Medications",medication:"Letrozole (Mamazol)",genericName:"Letrozole",brandName:"Mamazol",strength:"2.5 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:10,qty:"",sig:""},
  {id:"doc-14-letrozole-ovalia",medicineId:"MED-0114",category:"Fertility Medications",medication:"Letrozole (Ovalia)",genericName:"Letrozole",brandName:"Ovalia",strength:"2.5 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:10,qty:"",sig:""},
  {id:"doc-15-multivitamins-dha-obimin-plus",medicineId:"MED-0115",category:"Prenatal Care & Vitamins",medication:"Multivitamins + DHA (Obimin Plus)",genericName:"Multivitamins + DHA",brandName:"Obimin Plus",strength:"",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-16-multivitamins-dha-mosvit-elite",medicineId:"MED-0116",category:"Prenatal Care & Vitamins",medication:"Multivitamins + DHA (Mosvit Elite)",genericName:"Multivitamins + DHA",brandName:"Mosvit Elite",strength:"",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-17-multivitamins-dha",medicineId:"MED-0117",category:"Prenatal Care & Vitamins",medication:"Multivitamins + DHA",genericName:"Multivitamins + DHA",brandName:"",strength:"",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-18-multivitamins-amino-acids-onima",medicineId:"MED-0118",category:"Prenatal Care & Vitamins",medication:"Multivitamins + Amino Acids (Onima)",genericName:"Multivitamins + Amino Acids",brandName:"Onima",strength:"",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-19-multivitamins-amino-acids-moriamin-f",medicineId:"MED-0119",category:"Prenatal Care & Vitamins",medication:"Multivitamins + Amino Acids (Moriamin Forte)",genericName:"Multivitamins + Amino Acids",brandName:"Moriamin Forte",strength:"",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-20-lactobacillus-acidophilus-estriol-gy",medicineId:"MED-0120",category:"Vaginal Health",medication:"Lactobacillus acidophilus + Estriol (Gynoflor)",genericName:"Lactobacillus acidophilus + Estriol",brandName:"Gynoflor",strength:"",dosageForm:"Vaginal Tablet",route:"Vaginal",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:6,qty:"",sig:""},
  {id:"doc-21-dequalinium-chloride-fluomizin",medicineId:"MED-0121",category:"Vaginal Anti-infectives",medication:"Dequalinium Chloride (Fluomizin)",genericName:"Dequalinium Chloride",brandName:"Fluomizin",strength:"",dosageForm:"Vaginal Tablet",route:"Vaginal",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:6,qty:"",sig:""},
  {id:"doc-22-vitamin-d3-nat-d",medicineId:"MED-0122",category:"Vitamins & Supplements",medication:"Vitamin D3 (Nat D)",genericName:"Vitamin D3",brandName:"Nat D",strength:"",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-23-tetanus-toxoid",medicineId:"MED-0123",category:"Vaccines",medication:"Tetanus Toxoid",genericName:"Tetanus Toxoid",brandName:"",strength:"0.5 mL",dosageForm:"Injection",route:"Intramuscular",unit:"dose",packagingType:"Vial/Syringe",unitsPerPackage:1,qty:"",sig:""},
  {id:"doc-24-tetanus-diphtheria-and-acellular-per",medicineId:"MED-0124",category:"Vaccines",medication:"Tetanus, Diphtheria and Acellular Pertussis Vaccine (Tdap)",genericName:"Tetanus, Diphtheria and Acellular Pertussis Vaccine",brandName:"Tdap",strength:"0.5 mL",dosageForm:"Injection",route:"Intramuscular",unit:"dose",packagingType:"Vial/Syringe",unitsPerPackage:1,qty:"",sig:""},
  {id:"doc-25-influenza-vaccine",medicineId:"MED-0125",category:"Vaccines",medication:"Influenza Vaccine",genericName:"Influenza Vaccine",brandName:"",strength:"",dosageForm:"Injection",route:"Intramuscular",unit:"dose",packagingType:"Vial/Syringe",unitsPerPackage:1,qty:"",sig:""},
  {id:"doc-26-human-papillomavirus-9-valent-vaccin",medicineId:"MED-0126",category:"Vaccines",medication:"Human Papillomavirus 9-valent Vaccine (Gardasil 9)",genericName:"Human Papillomavirus 9-valent Vaccine",brandName:"Gardasil 9",strength:"",dosageForm:"Injection",route:"Intramuscular",unit:"dose",packagingType:"Vial/Syringe",unitsPerPackage:1,qty:"",sig:""},
  {id:"doc-27-methylergometrine-maleate-ergojen",medicineId:"MED-0127",category:"Uterotonics",medication:"Methylergometrine Maleate (Ergojen)",genericName:"Methylergometrine Maleate",brandName:"Ergojen",strength:"125 mcg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:10,qty:"",sig:""},
  {id:"doc-28-isoxuprine",medicineId:"MED-0128",category:"Uterine Relaxants",medication:"Isoxuprine",genericName:"Isoxuprine",brandName:"",strength:"10 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:20,qty:"",sig:""},
  {id:"doc-29-isoxuprine-tocoval",medicineId:"MED-0129",category:"Uterine Relaxants",medication:"Isoxuprine (Tocoval)",genericName:"Isoxuprine",brandName:"Tocoval",strength:"10 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:20,qty:"",sig:""},
  {id:"doc-30-isoxuprine-duvadilan",medicineId:"MED-0130",category:"Uterine Relaxants",medication:"Isoxuprine (Duvadilan)",genericName:"Isoxuprine",brandName:"Duvadilan",strength:"10 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:20,qty:"",sig:""},
  {id:"doc-31-evening-primrose-oil-epo-advance",medicineId:"MED-0131",category:"Vitamins & Supplements",medication:"Evening Primrose Oil (EPO Advance)",genericName:"Evening Primrose Oil",brandName:"EPO Advance",strength:"1000 mg",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-32-evening-primrose-oil-primavix",medicineId:"MED-0132",category:"Vitamins & Supplements",medication:"Evening Primrose Oil (Primavix)",genericName:"Evening Primrose Oil",brandName:"Primavix",strength:"1000 mg",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-33-evening-primrose-oil",medicineId:"MED-0133",category:"Vitamins & Supplements",medication:"Evening Primrose Oil",genericName:"Evening Primrose Oil",brandName:"",strength:"1000 mg",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-34-clomiphene-citrate-ova-mit",medicineId:"MED-0134",category:"Fertility Medications",medication:"Clomiphene Citrate (Ova-mit)",genericName:"Clomiphene Citrate",brandName:"Ova-mit",strength:"50 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:10,qty:"",sig:""},
  {id:"doc-35-clomiphene-citrate",medicineId:"MED-0135",category:"Fertility Medications",medication:"Clomiphene Citrate",genericName:"Clomiphene Citrate",brandName:"",strength:"50 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:10,qty:"",sig:""},
  {id:"doc-36-acetylcysteine",medicineId:"MED-0136",category:"Respiratory Medicines",medication:"Acetylcysteine",genericName:"Acetylcysteine",brandName:"",strength:"600 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Sachet/Box",unitsPerPackage:10,qty:"",sig:""},
  {id:"doc-37-dydrogesterone-duphaston",medicineId:"MED-0137",category:"Hormonal & Luteal Support",medication:"Dydrogesterone (Duphaston)",genericName:"Dydrogesterone",brandName:"Duphaston",strength:"10 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:20,qty:"",sig:""},
  {id:"doc-38-dydrogesterone-dydrotone",medicineId:"MED-0138",category:"Hormonal & Luteal Support",medication:"Dydrogesterone (Dydrotone)",genericName:"Dydrogesterone",brandName:"Dydrotone",strength:"10 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:20,qty:"",sig:""},
  {id:"doc-39-dydrogesterone",medicineId:"MED-0139",category:"Hormonal & Luteal Support",medication:"Dydrogesterone",genericName:"Dydrogesterone",brandName:"",strength:"10 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:20,qty:"",sig:""},
  {id:"doc-40-5-methyltetrahydrofolic-acid-glucosa",medicineId:"MED-0140",category:"Prenatal Care & Vitamins",medication:"5-Methyltetrahydrofolic Acid Glucosamine Salt (Quatrofol)",genericName:"5-Methyltetrahydrofolic Acid Glucosamine Salt",brandName:"Quatrofol",strength:"",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-41-folic-acid",medicineId:"MED-0141",category:"Prenatal Care & Vitamins",medication:"Folic Acid",genericName:"Folic Acid",brandName:"",strength:"5 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-42-malunggay-capsule-mamalac",medicineId:"MED-0142",category:"Vitamins & Supplements",medication:"Malunggay Capsule (Mamalac)",genericName:"Malunggay Capsule",brandName:"Mamalac",strength:"",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-43-malunggay-capsule",medicineId:"MED-0143",category:"Vitamins & Supplements",medication:"Malunggay Capsule",genericName:"Malunggay Capsule",brandName:"",strength:"",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-44-ferrous-sulfate-sorbifer-durules",medicineId:"MED-0144",category:"Prenatal Care & Vitamins",medication:"Ferrous Sulfate (Sorbifer Durules)",genericName:"Ferrous Sulfate",brandName:"Sorbifer Durules",strength:"",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-45-ferrous-sulfate-ferrovit",medicineId:"MED-0145",category:"Prenatal Care & Vitamins",medication:"Ferrous Sulfate (Ferrovit)",genericName:"Ferrous Sulfate",brandName:"Ferrovit",strength:"",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-46-multivitamins-with-iron-hemarate-fa",medicineId:"MED-0146",category:"Prenatal Care & Vitamins",medication:"Multivitamins with Iron (Hemarate FA)",genericName:"Multivitamins with Iron",brandName:"Hemarate FA",strength:"",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-47-metronidazole-protozole",medicineId:"MED-0147",category:"Anti-infectives",medication:"Metronidazole (Protozole)",genericName:"Metronidazole",brandName:"Protozole",strength:"500 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:20,qty:"",sig:""},
  {id:"doc-48-metronidazole-triconex-forte",medicineId:"MED-0148",category:"Anti-infectives",medication:"Metronidazole (Triconex Forte)",genericName:"Metronidazole",brandName:"Triconex Forte",strength:"500 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:20,qty:"",sig:""},
  {id:"doc-49-cefuroxime",medicineId:"MED-0149",category:"Antibiotics",medication:"Cefuroxime",genericName:"Cefuroxime",brandName:"",strength:"500 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:14,qty:"",sig:""},
  {id:"doc-50-cefuroxime-aerox",medicineId:"MED-0150",category:"Antibiotics",medication:"Cefuroxime (Aerox)",genericName:"Cefuroxime",brandName:"Aerox",strength:"500 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:14,qty:"",sig:""},
  {id:"doc-51-cefuroxime-zegen",medicineId:"MED-0151",category:"Antibiotics",medication:"Cefuroxime (Zegen)",genericName:"Cefuroxime",brandName:"Zegen",strength:"500 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:14,qty:"",sig:""},
  {id:"doc-52-cefuroxime-cefurex",medicineId:"MED-0152",category:"Antibiotics",medication:"Cefuroxime (Cefurex)",genericName:"Cefuroxime",brandName:"Cefurex",strength:"500 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:14,qty:"",sig:""},
  {id:"doc-53-cefuroxime-terxime",medicineId:"MED-0153",category:"Antibiotics",medication:"Cefuroxime (Terxime)",genericName:"Cefuroxime",brandName:"Terxime",strength:"500 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:14,qty:"",sig:""},
  {id:"doc-54-co-amoxiclav",medicineId:"MED-0154",category:"Antibiotics",medication:"Co-amoxiclav",genericName:"Co-amoxiclav",brandName:"",strength:"625 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:14,qty:"",sig:""},
  {id:"doc-55-co-amoxiclav-bactiv",medicineId:"MED-0155",category:"Antibiotics",medication:"Co-amoxiclav (Bactiv)",genericName:"Co-amoxiclav",brandName:"Bactiv",strength:"625 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:14,qty:"",sig:""},
  {id:"doc-56-dienogest-riliz",medicineId:"MED-0156",category:"Hormonal Therapy",medication:"Dienogest (Riliz)",genericName:"Dienogest",brandName:"Riliz",strength:"2 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:28,qty:"",sig:""},
  {id:"doc-57-dienogest-visanne",medicineId:"MED-0157",category:"Hormonal Therapy",medication:"Dienogest (Visanne)",genericName:"Dienogest",brandName:"Visanne",strength:"2 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:28,qty:"",sig:""},
  {id:"doc-58-dienogest-vinca",medicineId:"MED-0158",category:"Hormonal Therapy",medication:"Dienogest (Vinca)",genericName:"Dienogest",brandName:"Vinca",strength:"2 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:28,qty:"",sig:""},
  {id:"doc-59-vitamin-c-zinc-pearly-c",medicineId:"MED-0159",category:"Vitamins & Supplements",medication:"Vitamin C + Zinc (Pearly C)",genericName:"Vitamin C + Zinc",brandName:"Pearly C",strength:"",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-60-vitamin-c-zinc-immunpro",medicineId:"MED-0160",category:"Vitamins & Supplements",medication:"Vitamin C + Zinc (ImmunPro)",genericName:"Vitamin C + Zinc",brandName:"ImmunPro",strength:"",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-61-mbp-complex-zeman",medicineId:"MED-0161",category:"Vitamins & Supplements",medication:"MBP Complex (Zeman)",genericName:"MBP Complex",brandName:"Zeman",strength:"",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-62-vitamin-e",medicineId:"MED-0162",category:"Vitamins & Supplements",medication:"Vitamin E",genericName:"Vitamin E",brandName:"",strength:"",dosageForm:"Capsule",route:"Oral",unit:"capsule",packagingType:"Bottle/Box",unitsPerPackage:30,qty:"",sig:""},
  {id:"doc-63-drospirenone-ethinylestradiol-ermina",medicineId:"MED-0163",category:"Hormonal Contraceptives",medication:"Drospirenone + Ethinylestradiol (Ermina)",genericName:"Drospirenone + Ethinylestradiol",brandName:"Ermina",strength:"3 mg/20 mcg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:28,qty:"",sig:""},
  {id:"doc-64-drospirenone-ethinylestradiol-yaz",medicineId:"MED-0164",category:"Hormonal Contraceptives",medication:"Drospirenone + Ethinylestradiol (Yaz)",genericName:"Drospirenone + Ethinylestradiol",brandName:"Yaz",strength:"3 mg/20 mcg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:28,qty:"",sig:""},
  {id:"doc-65-drospirenone-ethinylestradiol-erin",medicineId:"MED-0165",category:"Hormonal Contraceptives",medication:"Drospirenone + Ethinylestradiol (Erin)",genericName:"Drospirenone + Ethinylestradiol",brandName:"Erin",strength:"3 mg/20 mcg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:28,qty:"",sig:""},
  {id:"doc-66-ethinylestradiol-levonorgestrel-lady",medicineId:"MED-0166",category:"Hormonal Contraceptives",medication:"Ethinylestradiol + Levonorgestrel (Lady)",genericName:"Ethinylestradiol + Levonorgestrel",brandName:"Lady",strength:"30 mcg/150 mcg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:28,qty:"",sig:""},
  {id:"doc-67-ethinylestradiol-levonorgestrel-trus",medicineId:"MED-0167",category:"Hormonal Contraceptives",medication:"Ethinylestradiol + Levonorgestrel (Trust)",genericName:"Ethinylestradiol + Levonorgestrel",brandName:"Trust",strength:"30 mcg/125 mcg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:28,qty:"",sig:""},
  {id:"doc-68-aspirin-80mg",medicineId:"MED-0168",category:"Antiplatelet Medicines",medication:"Aspirin 80 mg",genericName:"Aspirin",brandName:"",strength:"80 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:30,qty:"",sig:"1 tablet once a day\n2 tablets once a day"},
  {id:"doc-69-aspirin-100mg",medicineId:"MED-0169",category:"Antiplatelet Medicines",medication:"Aspirin 100 mg",genericName:"Aspirin",brandName:"",strength:"100 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:30,qty:"",sig:"1 tablet once a day\n1 1/2 tablet once a day"},
  {id:"doc-70-levocetirizine-5mg",medicineId:"MED-0170",category:"Allergy Medicines",medication:"Levocetirizine 5 mg",genericName:"Levocetirizine",brandName:"",strength:"5 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:10,qty:"",sig:"1 tablet once a day"},
  {id:"doc-71-levocetirizine-montelukast",medicineId:"MED-0171",category:"Allergy Medicines",medication:"Levocetirizine 5 mg + Montelukast 10 mg",genericName:"Levocetirizine + Montelukast",brandName:"",strength:"5 mg + 10 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:10,qty:"",sig:"1 tablet once a day"},
  {id:"doc-72-nifedipine-5mg",medicineId:"MED-0172",category:"Antihypertensives",medication:"Nifedipine 5 mg",genericName:"Nifedipine",brandName:"",strength:"5 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:30,qty:"",sig:"1 tablet once a day\n1 tablet 2x a day"},
  {id:"doc-73-amlodipine-5mg",medicineId:"MED-0173",category:"Antihypertensives",medication:"Amlodipine 5 mg",genericName:"Amlodipine",brandName:"",strength:"5 mg",dosageForm:"Tablet",route:"Oral",unit:"tablet",packagingType:"Blister/Box",unitsPerPackage:30,qty:"",sig:""},
  {"id": "doc-174-clotrimazole-100mg", "medicineId": "MED-0174", "category": "Anti-infectives", "medication": "Clotrimazole 100 mg", "genericName": "Clotrimazole", "brandName": "", "strength": "100 mg", "dosageForm": "", "route": "", "unit": "unit", "packagingType": "", "unitsPerPackage": 1, "qty": "", "sig": ""},
  {"id": "doc-175-candibec-cream", "medicineId": "MED-0175", "category": "Anti-infectives", "medication": "Candibec Clotrimazole + Beclomethasone Dipropionate 10 mg + 250 mcg", "genericName": "Clotrimazole + Beclomethasone Dipropionate", "brandName": "Candibec", "strength": "10 mg + 250 mcg", "dosageForm": "Cream", "route": "Topical", "unit": "unit", "packagingType": "", "unitsPerPackage": 1, "qty": "", "sig": "Apply to affected area 2x a day for 1 week"},
  {"id": "doc-176-metronidazole-miconazole", "medicineId": "MED-0176", "category": "Anti-infectives", "medication": "Metronidazole + Miconazole 500 mg + 100 mg", "genericName": "Metronidazole + Miconazole", "brandName": "", "strength": "500 mg + 100 mg", "dosageForm": "", "route": "", "unit": "unit", "packagingType": "", "unitsPerPackage": 1, "qty": "", "sig": ""},
  {"id": "doc-177-fluconazole-150mg", "medicineId": "MED-0177", "category": "Anti-infectives", "medication": "Fluconazole 150 mg", "genericName": "Fluconazole", "brandName": "", "strength": "150 mg", "dosageForm": "", "route": "", "unit": "unit", "packagingType": "", "unitsPerPackage": 1, "qty": "", "sig": ""},
  {"id": "doc-178-progesterone-heragest", "medicineId": "MED-0178", "category": "Hormonal & Luteal Support", "medication": "Progesterone (HERAGEST)", "genericName": "Progesterone", "brandName": "HERAGEST", "strength": "200 mg", "dosageForm": "Vaginal Tablet", "route": "Vaginal", "unit": "tablet", "packagingType": "", "unitsPerPackage": 1, "qty": "", "sig": "Insert 1 tablet into the vagina once a day\nInsert 2 tablets into the vagina once a day\nInsert 2 tablets into the vagina 2x a day"}
];

function rxCatalogMedicineRecord(item, now = new Date().toISOString()) {
  return {
    medicineId: item.medicineId,
    sourceRxCatalogId: item.id,
    genericName: item.genericName,
    brandName: item.brandName || '',
    strength: item.strength || '',
    dosageForm: item.dosageForm || '',
    route: item.route || '',
    category: item.category || 'Other OB-Gyne Medications',
    packagingType: item.packagingType || 'Bottle/Box',
    unit: item.unit || 'unit',
    unitsPerPackage: Number(item.unitsPerPackage || 1),
    manufacturer: '',
    defaultSupplier: '',
    barcode: '',
    description: `Preloaded from RX Prescription Medicine Library (${item.medication}).`,
    defaultSig: item.sig || '',
    defaultFrequency: '',
    defaultDuration: '',
    storageInstructions: 'Store in a cool, dry place.',
    inventoryTrackingEnabled: false,
    lowStockThreshold: 10,
    reorderQuantity: Number(item.unitsPerPackage || 30),
    maximumStock: 0,
    expiryWarningDays: 90,
    status: 'Active',
    createdAt: now,
    createdBy: 'RX Prescription Medicine Library',
    updatedAt: now,
    updatedBy: 'RX Prescription Medicine Library',
    syncStatus: 'synced'
  };
}

function medicineDuplicateKey(record) {
  return [record.genericName, record.brandName, record.strength, record.dosageForm, record.route]
    .map(value => String(value || '').trim().toLowerCase())
    .join('|');
}

function ensureRxCatalogInMedicineInventory() {
  const CATALOG_VERSION = 'doctor-list-2026-10-v2';
  const versionKey = 'obgyne_rx_catalog_version';
  const now = new Date().toISOString();
  const existing = invRead(INV_KEYS.library, []);
  const rows = Array.isArray(existing) ? existing.slice() : [];
  const catalogIds = new Set(RX_CATALOG.map(item => item.id));
  const catalogMedicineIds = new Set(RX_CATALOG.map(item => item.medicineId));
  const referencedMedicineIds = new Set();
  Object.keys(INV_COLLECTION_KEY).filter(name => name !== 'MedicationLibrary').forEach(name => {
    (invCollection(name) || []).forEach(record => {
      if (record && record.medicineId) referencedMedicineIds.add(String(record.medicineId));
    });
  });

  const nextRows = [];
  const consumedIndexes = new Set();
  RX_CATALOG.forEach(item => {
    const expected = rxCatalogMedicineRecord(item, now);
    const key = medicineDuplicateKey(expected);
    let index = rows.findIndex((row, rowIndex) => !consumedIndexes.has(rowIndex) && (row.sourceRxCatalogId === item.id || medicineDuplicateKey(row) === key));
    const current = index >= 0 ? rows[index] : null;
    if (index >= 0) consumedIndexes.add(index);
    if (current?.syncStatus === 'synced' || current?.syncStatus === 'pending') {
      nextRows.push(current);
      return;
    }
    const systemManaged = !current || !current.createdBy || ['System','RX Prescription Medicine Library'].includes(current.createdBy);
    const merged = Object.assign({}, expected, current || {}, {
      medicineId: current && current.medicineId ? current.medicineId : item.medicineId,
      sourceRxCatalogId: item.id,
      status: 'Active'
    });
    // Clinical catalog fields follow the doctor's approved list. Preserve clinic inventory settings and supplier data.
    ['genericName','brandName','strength','dosageForm','route','category','packagingType','unit','unitsPerPackage','defaultSig','description'].forEach(field => {
      merged[field] = expected[field];
    });
    if (systemManaged) {
      merged.updatedAt = now;
      merged.updatedBy = 'Doctor-approved Medicine Library';
    }
    nextRows.push(merged);
  });

  rows.forEach((row, index) => {
    if (consumedIndexes.has(index)) return;
    const systemManaged = !row.createdBy || ['System','RX Prescription Medicine Library'].includes(row.createdBy);
    const isOldCatalogRecord = systemManaged && (row.sourceRxCatalogId || /^MED-\d{4}$/.test(String(row.medicineId || '')));
    if (!isOldCatalogRecord || ['synced', 'pending'].includes(row.syncStatus)) {
      nextRows.push(row); // preserve administrator-created medicines
      return;
    }
    if (referencedMedicineIds.has(String(row.medicineId || ''))) {
      nextRows.push(Object.assign({}, row, {
        status: 'Inactive',
        sourceRxCatalogId: '',
        updatedAt: now,
        updatedBy: 'Medicine Catalog Migration',
        description: `${row.description || ''} Archived because it is not in the doctor-approved medicine list.`.trim()
      }));
    }
  });

  const changed = JSON.stringify(nextRows) !== JSON.stringify(rows);
  if (changed || !existing.length) invWrite(INV_KEYS.library, nextRows);

  return nextRows;
}

let inventoryState = {
  selectedMedicineId: '',
  tab: 'overview',
  search: '',
  filter: 'all',
  sort: 'name'
};

function invRead(key, fallback = []) {
  return readLocal(key, fallback);
}

function invWrite(key, value) {
  writeLocal(key, value);
}

function inventorySettings() {
  return Object.assign({}, INVENTORY_DEFAULT_SETTINGS, invRead(INV_KEYS.settings, {}));
}

function initializeMedicineInventory() {
  const rows = ensureRxCatalogInMedicineInventory();
  if (!inventoryState.selectedMedicineId) {
    const first = rows[0];
    inventoryState.selectedMedicineId = first ? first.medicineId : '';
  }
  repairDuplicatePostedPhysicalCounts();
}


function physicalCountCanonicalItems(sessionId) {
  const items = invCollection('PhysicalCountItems').filter(i => i.countSessionId === sessionId && !i.isDuplicate);
  const byMedicine = new Map();
  items.forEach(i => {
    const existing = byMedicine.get(i.medicineId);
    // Prefer the most recently updated canonical row when legacy data already contains duplicates.
    if (!existing || String(i.updatedAt || i.createdAt || '') > String(existing.updatedAt || existing.createdAt || '')) {
      byMedicine.set(i.medicineId, i);
    }
  });
  return Array.from(byMedicine.values());
}

function repairDuplicatePostedPhysicalCounts() {
  const sessions = invCollection('PhysicalCountSessions');
  const items = invCollection('PhysicalCountItems');
  const adjustments = invCollection('MedicineAdjustments');
  const batches = inventoryBatches();
  const ledger = inventoryLedger();
  let changed = false;

  // Only repair already-posted sessions where the stored count has duplicate rows.
  // A correction is automatic only when the current stock still equals the erroneous
  // posted target, which means no later stock movement has occurred after the bad post.
  sessions.forEach(session => {
    if (!/reconciled\s*-?\s*posted|posted/i.test(String(session.status || ''))) return;
    if (session.correctionStatus === 'Corrected Duplicate Posting') return;

    const sessionItems = items.filter(i => i.countSessionId === session.countSessionId);
    const groups = new Map();
    sessionItems.forEach(i => {
      if (!groups.has(i.medicineId)) groups.set(i.medicineId, []);
      groups.get(i.medicineId).push(i);
    });
    const duplicateGroups = Array.from(groups.entries()).filter(([, rows]) => rows.length > 1);
    if (!duplicateGroups.length) return;

    let sessionChanged = false;
    duplicateGroups.forEach(([medicineId, rows]) => {
      const counts = rows.map(i => Number(i.finalAcceptedCount || 0));
      const uniqueCounts = Array.from(new Set(counts));
      // Only automatically repair exact duplicate rows. Differing recounts require manual review.
      if (uniqueCounts.length !== 1) return;

      const intended = counts[0];
      const postedAdj = adjustments.find(a => a.countSessionId === session.countSessionId && a.medicineId === medicineId && String(a.status || '').toLowerCase() === 'posted');
      if (!postedAdj) return;

      const currentStock = medicineStock(medicineId).physical;
      const erroneousTarget = Number(postedAdj.physicalCount || 0);
      // Safety: only auto-correct when stock is still exactly the value created by the bad posting.
      if (currentStock !== erroneousTarget || erroneousTarget === intended) return;

      const correctionDelta = intended - currentStock;
      if (!applyPhysicalCountStockDelta(medicineId, correctionDelta, batches, session, 'Duplicate physical count posting correction')) return;

      const now = new Date().toISOString();
      const previousAdjustment = Object.assign({}, postedAdj);
      postedAdj.status = 'Superseded - Duplicate Posting';
      postedAdj.supersededBy = `${postedAdj.adjustmentId}-CORR`;
      postedAdj.supersededAt = now;
      postedAdj.correctionReason = 'Duplicate PhysicalCountItems caused the original posting to multiply the counted quantity.';
      postedAdj.syncStatus = 'pending';
      queueInventoryRecord('MedicineAdjustments', postedAdj, 'save');

      const correctionId = `${postedAdj.adjustmentId}-CORR`;
      const correction = {
        adjustmentId: correctionId,
        countSessionId: session.countSessionId,
        medicineId,
        batchId: '',
        batchNumber: '',
        systemQuantity: currentStock,
        physicalCount: intended,
        difference: correctionDelta,
        adjustmentDirection: correctionDelta > 0 ? 'Positive' : correctionDelta < 0 ? 'Negative' : 'Matched',
        adjustmentQuantity: Math.abs(correctionDelta),
        adjustmentClassification: 'Duplicate Physical Count Posting Correction',
        auditorName: getSettings().doctorName || session.approvedBy || session.verifiedBy || '',
        verifiedBy: session.verifiedBy || '',
        approvedBy: session.approvedBy || getSettings().doctorName || '',
        auditReferenceCode: session.referenceCode || '',
        justification: 'Corrected an erroneous posted physical count caused by duplicate count-item rows. Approved physical quantity retained as the single source for the session.',
        correctionOfAdjustmentId: postedAdj.adjustmentId,
        adjustmentDate: now,
        status: 'Posted',
        createdAt: now,
        createdBy: getCurrentUser()?.fullName || getCurrentUser()?.username || 'Clinic User',
        syncStatus: 'pending'
      };
      adjustments.unshift(correction);
      queueInventoryRecord('MedicineAdjustments', correction, 'save');

      if (correctionDelta !== 0) {
        const balance = medicineStock(medicineId);
        const line = {
          ledgerId: createId('LED'),
          transactionId: correctionId,
          transactionType: 'Duplicate Physical Count Posting Correction',
          medicineId,
          medicine: (() => { const m = inventoryMedicines().find(x => x.medicineId === medicineId); return m ? `${m.genericName || ''} ${m.strength || ''}`.trim() : medicineId; })(),
          batchId: '', patientId: '', referenceNumber: session.referenceCode || '',
          quantityIn: correctionDelta > 0 ? correctionDelta : 0,
          quantityOut: correctionDelta < 0 ? Math.abs(correctionDelta) : 0,
          usableStockEffect: correctionDelta,
          physicalStockEffect: correctionDelta,
          runningUsableBalance: balance.usable,
          runningPhysicalBalance: balance.physical,
          responsibleUser: getSettings().doctorName || 'Clinic User',
          auditor: getSettings().doctorName || session.approvedBy || '',
          reason: correction.justification,
          status: 'Posted',
          originalTransactionId: postedAdj.adjustmentId,
          syncStatus: 'pending'
        };
        ledger.unshift(line);
        queueInventoryRecord('MedicineLedger', line, 'save');
      }

      // Keep the historical evidence but ensure all views use one canonical count row.
      let canonical = rows[0];
      rows.slice(1).forEach((dupe, index) => {
        dupe.isDuplicate = true;
        dupe.duplicateOf = canonical.countItemId;
        dupe.duplicateReason = 'Legacy duplicate PhysicalCountItem from repeated save before duplicate-save protection.';
        dupe.verificationStatus = 'Superseded Duplicate';
        dupe.supersededAt = now;
        dupe.syncStatus = 'pending';
        queueInventoryRecord('PhysicalCountItems', dupe, 'save');
      });
      canonical.isDuplicate = false;
      canonical.verificationStatus = 'Reconciled';
      canonical.finalAcceptedCount = intended;
      canonical.difference = intended - Number(canonical.systemQuantity || 0);
      canonical.reconciledAt = session.reconciledAt || now;
      canonical.reconciledBy = session.reconciledBy || session.approvedBy || getSettings().doctorName || '';
      canonical.reconciliationCorrection = 'Duplicate rows superseded; approved physical count retained.';
      canonical.syncStatus = 'pending';
      queueInventoryRecord('PhysicalCountItems', canonical, 'save');

      sessionChanged = true;
      changed = true;
    });

    if (sessionChanged) {
      session.correctionStatus = 'Corrected Duplicate Posting';
      session.correctionDate = new Date().toISOString();
      session.correctionNotes = 'Original posting multiplied one physical count because duplicate count-item rows existed. Duplicate rows were superseded and inventory was corrected to the single approved physical count where no later stock movement had occurred.';
      session.syncStatus = 'pending';
      queueInventoryRecord('PhysicalCountSessions', session, 'save');
      inventoryAudit('Corrected duplicate physical count posting', 'PhysicalCountSessions', session.countSessionId, { status: session.status }, { status: session.status, correctionStatus: session.correctionStatus }, session.correctionNotes);
    }
  });

  if (changed) {
    saveInvCollection('MedicineBatches', batches);
    saveInvCollection('MedicineAdjustments', adjustments);
    saveInvCollection('MedicineLedger', ledger);
    saveInvCollection('PhysicalCountItems', items);
    saveInvCollection('PhysicalCountSessions', sessions);
    autoUploadInventory();
  }
}

function applyPhysicalCountStockDelta(medicineId, delta, batches, session, reason) {
  if (!delta) return true;
  const medBatches = batches.filter(b => b.medicineId === medicineId && b.status !== 'Reversed');
  if (delta > 0) {
    const targetBatch = medBatches.slice().sort((a,b)=>String(a.expirationDate||'9999').localeCompare(String(b.expirationDate||'9999')))[0];
    if (targetBatch) {
      targetBatch.physicalQuantity = Math.max(0, Number(targetBatch.physicalQuantity || 0) + delta);
      targetBatch.usableQuantity = Math.max(0, Number(targetBatch.usableQuantity || 0) + delta);
      targetBatch.updatedAt = new Date().toISOString();
      targetBatch.syncStatus = 'pending';
      queueInventoryRecord('MedicineBatches', targetBatch, 'save');
    } else {
      const units = Math.max(1, Number(inventoryMedicines().find(m=>m.medicineId===medicineId)?.unitsPerPackage || 1));
      const batch = {
        batchId:createId('BAT'), medicineId,
        batchNumber:`CORR-${String(session.countSessionId).replace(/[^A-Za-z0-9-]/g,'-')}`,
        supplier:'', invoiceNumber:'', purchaseOrderNumber:'', deliveryDate:session.countDate || new Date().toISOString().slice(0,10),
        manufacturingDate:'', expirationDate:'', packageQuantity:delta, unitsPerPackage:units,
        quantityReceived:delta, physicalQuantity:delta, usableQuantity:delta, quarantinedQuantity:0,
        pendingDisposalQuantity:0, writtenOffQuantity:0, unitCost:0, totalCost:0,
        storageLocation:session.storageLocation || inventorySettings().defaultStorageLocation,
        status:'Active', createdAt:new Date().toISOString(), createdBy:getSettings().doctorName || 'Clinic User',
        updatedAt:new Date().toISOString(), syncStatus:'pending'
      };
      batches.push(batch);
      queueInventoryRecord('MedicineBatches', batch, 'save');
    }
    return true;
  }

  let remaining=Math.abs(delta);
  for (const b of medBatches.slice().sort((a,b)=>String(a.expirationDate||'9999').localeCompare(String(b.expirationDate||'9999')))) {
    const take=Math.min(remaining,Math.max(0,Number(b.physicalQuantity||0)));
    if(take<=0)continue;
    b.physicalQuantity=Math.max(0,Number(b.physicalQuantity||0)-take);
    b.usableQuantity=Math.max(0,Number(b.usableQuantity||0)-take);
    b.updatedAt=new Date().toISOString();
    b.syncStatus='pending';
    queueInventoryRecord('MedicineBatches', b, 'save');
    remaining-=take;
    if(remaining<=0)break;
  }
  if(remaining>0)return false;
  return true;
}

function invCollection(name) {
  const key = INV_COLLECTION_KEY[name];
  return key ? invRead(key, []) : [];
}

function saveInvCollection(name, rows) {
  const key = INV_COLLECTION_KEY[name];
  if (key) invWrite(key, rows);
}

function invNextId(prefix, rows, field) {
  const year = new Date().getFullYear();
  const numeric = rows.map(r => String(r[field] || '').match(/(\d+)$/)).filter(Boolean).map(m => Number(m[1]));
  return `${prefix}-${year}-${String((numeric.length ? Math.max(...numeric) : 0) + 1).padStart(4, '0')}`;
}

function medicineNextId() {
  const rows = invCollection('MedicationLibrary');
  const nums = rows.map(r => Number(String(r.medicineId || '').replace(/\D/g, '')) || 0);
  return `MED-${String((nums.length ? Math.max(...nums) : 0) + 1).padStart(4, '0')}`;
}

function inventoryMedicines() { return invCollection('MedicationLibrary'); }
function inventoryBatches() { return invCollection('MedicineBatches'); }
function inventoryLedger() { return invCollection('MedicineLedger'); }

function activeBatchesForMedicine(medicineId, includeExpired = false) {
  const now = new Date();
  return inventoryBatches().filter(b => b.medicineId === medicineId && b.status !== 'Reversed' && Number(b.physicalQuantity || 0) > 0)
    .filter(b => includeExpired || !b.expirationDate || new Date(b.expirationDate + 'T23:59:59') >= now)
    .sort((a, b) => String(a.expirationDate || '9999').localeCompare(String(b.expirationDate || '9999')));
}

function batchUsableQuantity(batch) {
  if (!batch || batch.status === 'Reversed') return 0;
  if (batch.expirationDate && new Date(batch.expirationDate + 'T23:59:59') < new Date()) return 0;
  return Math.max(0, Number(batch.physicalQuantity || 0) - Number(batch.quarantinedQuantity || 0) - Number(batch.pendingDisposalQuantity || 0));
}

function medicineStock(medicineId) {
  const batches = inventoryBatches().filter(b => b.medicineId === medicineId && b.status !== 'Reversed');
  let usable = 0, physical = 0, quarantined = 0, pendingDisposal = 0, expired = 0;
  batches.forEach(b => {
    const qty = Math.max(0, Number(b.physicalQuantity || 0));
    physical += qty;
    quarantined += Math.max(0, Number(b.quarantinedQuantity || 0));
    pendingDisposal += Math.max(0, Number(b.pendingDisposalQuantity || 0));
    const isExpired = b.expirationDate && new Date(b.expirationDate + 'T23:59:59') < new Date();
    if (isExpired) expired += qty;
    else usable += batchUsableQuantity(b);
  });
  const valid = activeBatchesForMedicine(medicineId, false);
  return {
    usable, physical, quarantined, pendingDisposal, expired,
    activeBatches: valid.length,
    earliestExpiration: valid.length ? valid[0].expirationDate : ''
  };
}

function medicineStatus(med) {
  if (!med) return 'Inactive';
  if (med.status !== 'Active') return 'Inactive';
  if (!med.inventoryTrackingEnabled) return 'Inventory Not Tracked';
  const s = medicineStock(med.medicineId);
  if (s.usable <= 0 && s.expired > 0) return 'Expired Stock Only';
  if (s.usable <= 0 && s.quarantined > 0) return 'Quarantined Stock Only';
  if (s.usable <= 0) return 'Out of Stock';
  if (s.usable <= Number(med.lowStockThreshold || 0)) return 'Low Stock';
  const warn = Number(med.expiryWarningDays || 90);
  if (s.earliestExpiration) {
    const days = Math.ceil((new Date(s.earliestExpiration) - new Date()) / 86400000);
    if (days >= 0 && days <= warn) return 'Expiring Soon';
  }
  return 'In Stock';
}

function stockClass(status) {
  if (status === 'In Stock') return 'inv-good';
  if (status === 'Low Stock') return 'inv-warn';
  if (['Out of Stock','Expired Stock Only','Pending Disposal'].includes(status)) return 'inv-bad';
  if (status === 'Expiring Soon') return 'inv-info';
  return 'inv-muted';
}

function medicationLibraryForRx() {
  initializeMedicineInventory();
  return inventoryMedicines().filter(m => m.status === 'Active').map(m => {
    const stock = medicineStock(m.medicineId);
    const status = medicineStatus(m);
    return {
      id: m.medicineId,
      medicineId: m.medicineId,
      category: m.category || 'Other OB-Gyne Medications',
      medication: [m.genericName, m.brandName ? `(${m.brandName})` : ''].filter(Boolean).join(' '),
      dosage: [m.strength, m.dosageForm].filter(Boolean).join(' '),
      qty: '', sig: m.defaultSig || '',
      time: Array.isArray(m.defaultTimes) ? m.defaultTimes.join(', ') : (m.defaultTimes || ''),
      defaultTimes: Array.isArray(m.defaultTimes) ? m.defaultTimes.slice() : [],
      stock, status, inventoryTrackingEnabled: !!m.inventoryTrackingEnabled, unit: m.unit || 'unit'
    };
  });
}

function getRxMedicine(id) { return medicationLibraryForRx().find(m => m.id === id); }

function queueInventoryRecord(collection, record, action = 'save') {
  if (!record) return;
  addToSyncQueue({ type: 'inventory_record', action, data: { collection, record } });
}

function inventoryAudit(action, recordType, recordId, previousValue, newValue, reason = '') {
  const rows = invCollection('InventoryAuditLog');
  const item = {
    auditLogId: createId('AUD'), dateTime: new Date().toISOString(),
    user: getSettings().doctorName || 'Clinic User', action, recordType, recordId,
    previousValue: previousValue || null, newValue: newValue || null, reason,
    sessionInformation: navigator.userAgent, syncStatus: 'pending'
  };
  rows.unshift(item); saveInvCollection('InventoryAuditLog', rows); queueInventoryRecord('InventoryAuditLog', item);
}

function addLedger(entry) {
  const rows = inventoryLedger();
  const medicine = inventoryMedicines().find(m => m.medicineId === entry.medicineId);
  const balances = medicineStock(entry.medicineId);
  const item = Object.assign({
    ledgerId: createId('LED'), transactionDate: new Date().toISOString(), transactionId: '', transactionType: '',
    medicineId: entry.medicineId, medicine: medicine ? `${medicine.genericName} ${medicine.strength}` : '', batchId: '',
    patientId: '', referenceNumber: '', quantityIn: 0, quantityOut: 0, usableStockEffect: 0,
    physicalStockEffect: 0, runningUsableBalance: balances.usable, runningPhysicalBalance: balances.physical,
    responsibleUser: getSettings().doctorName || 'Clinic User', auditor: '', reason: '', status: 'Posted', originalTransactionId: '',
    syncStatus: 'pending'
  }, entry);
  rows.unshift(item); saveInvCollection('MedicineLedger', rows); queueInventoryRecord('MedicineLedger', item);
  return item;
}

function inventorySummary() {
  const meds = inventoryMedicines();
  const tracked = meds.filter(m => m.inventoryTrackingEnabled);
  const statuses = tracked.map(m => medicineStatus(m));
  const batches = inventoryBatches();
  const today = new Date();
  const expiring = batches.filter(b => b.expirationDate && new Date(b.expirationDate) >= today && (new Date(b.expirationDate) - today) / 86400000 <= 90).length;
  const expired = batches.filter(b => b.expirationDate && new Date(b.expirationDate) < today && Number(b.physicalQuantity || 0) > 0).length;
  return {
    library: meds.length, tracked: tracked.length,
    usable: tracked.reduce((n, m) => n + medicineStock(m.medicineId).usable, 0),
    low: statuses.filter(s => s === 'Low Stock').length,
    out: statuses.filter(s => ['Out of Stock','Expired Stock Only','Quarantined Stock Only'].includes(s)).length,
    expiring, expired,
    pendingDisposal: batches.reduce((n,b) => n + Number(b.pendingDisposalQuantity || 0),0),
    counts: invCollection('PhysicalCountSessions').filter(x => x.status === 'Posted').length,
    positive: invCollection('MedicineAdjustments').filter(x => x.adjustmentDirection === 'Positive' && x.status === 'Posted').reduce((n,x)=>n+Number(x.adjustmentQuantity||0),0),
    writeoffs: invCollection('MedicineWriteOffs').filter(x => x.status === 'Posted').reduce((n,x)=>n+Number(x.quantity||0),0),
    reversals: invCollection('TransactionReversals').filter(x => x.status === 'Posted').length
  };
}

function renderInventoryScreen() {
  initializeMedicineInventory();
  const all = inventoryMedicines();
  const q = inventoryState.search.toLowerCase().trim();
  let rows = all.filter(m => {
    const status = medicineStatus(m);
    const text = [m.medicineId,m.genericName,m.brandName,m.strength,m.dosageForm,m.category,m.defaultSupplier,m.barcode].join(' ').toLowerCase();
    if (q && !text.includes(q)) return false;
    if (inventoryState.filter === 'tracked' && !m.inventoryTrackingEnabled) return false;
    if (inventoryState.filter === 'untracked' && m.inventoryTrackingEnabled) return false;
    if (inventoryState.filter === 'instock' && status !== 'In Stock') return false;
    if (inventoryState.filter === 'low' && status !== 'Low Stock') return false;
    if (inventoryState.filter === 'out' && !status.includes('Out of Stock') && !status.includes('Only')) return false;
    if (inventoryState.filter === 'expiring' && status !== 'Expiring Soon') return false;
    if (inventoryState.filter === 'inactive' && m.status === 'Active') return false;
    return true;
  });
  rows.sort((a,b) => {
    if (inventoryState.sort === 'stockHigh') return medicineStock(b.medicineId).usable - medicineStock(a.medicineId).usable;
    if (inventoryState.sort === 'stockLow') return medicineStock(a.medicineId).usable - medicineStock(b.medicineId).usable;
    if (inventoryState.sort === 'expiry') return String(medicineStock(a.medicineId).earliestExpiration || '9999').localeCompare(String(medicineStock(b.medicineId).earliestExpiration || '9999'));
    return String(a.genericName).localeCompare(String(b.genericName));
  });
  if (!rows.some(m => m.medicineId === inventoryState.selectedMedicineId)) inventoryState.selectedMedicineId = rows[0] ? rows[0].medicineId : '';
  const selected = all.find(m => m.medicineId === inventoryState.selectedMedicineId);
  return `<div class="inventory-page">
    <div class="inventory-toolbar">
      <div><h2>Medicine Inventory</h2></div>
      <div class="inventory-actions"><button class="btn" onclick="openMedicineModal()">+ Add Medicine</button><button class="btn" onclick="openInventoryReport()">Generate Report</button></div>
    </div>
    <div class="inventory-controls">
      <input aria-label="Search medicines" placeholder="Search medicine, supplier, batch, invoice, ID or barcode" value="${attr(inventoryState.search)}" oninput="inventoryState.search=this.value; render()">
      <select onchange="inventoryState.filter=this.value; render()">${[['all','All Medicines'],['tracked','Inventory Tracked'],['untracked','Inventory Not Tracked'],['instock','In Stock'],['low','Low Stock'],['out','Out of Stock'],['expiring','Expiring Soon'],['inactive','Inactive']].map(x=>`<option value="${x[0]}" ${inventoryState.filter===x[0]?'selected':''}>${x[1]}</option>`).join('')}</select>
      <select onchange="inventoryState.sort=this.value; render()">${[['name','Medicine name'],['stockHigh','Highest stock'],['stockLow','Lowest stock'],['expiry','Earliest expiration']].map(x=>`<option value="${x[0]}" ${inventoryState.sort===x[0]?'selected':''}>${x[1]}</option>`).join('')}</select>
    </div>
    <div class="inventory-workspace">
      <div class="medicine-directory">${rows.length ? rows.map(renderMedicineCard).join('') : '<div class="empty-state">No medicines match the current filter.</div>'}</div>
      <div class="medicine-detail">${selected ? renderMedicineDetail(selected) : '<div class="empty-state">Select or add a medicine.</div>'}</div>
    </div>
  </div>`;
}

function setInventoryFilter(value) { inventoryState.filter = value; render(); }
function selectInventoryMedicine(id) { inventoryState.selectedMedicineId = id; inventoryState.tab = 'overview'; render(); }

function renderMedicineCard(m) {
  const s = medicineStock(m.medicineId); const status = medicineStatus(m);
  return `<button class="medicine-card ${inventoryState.selectedMedicineId===m.medicineId?'selected':''}" onclick="selectInventoryMedicine('${attr(m.medicineId)}')">
    <div class="medicine-card-title"><b>${esc(m.genericName)}</b><span class="inv-badge ${stockClass(status)}">${esc(status)}</span></div>
    <small>${esc([m.brandName,m.strength,m.dosageForm].filter(Boolean).join(' · '))}</small>
    <div class="medicine-card-stats"><span>Usable: <b>${s.usable} ${esc(m.unit||'unit')}</b></span><span>Physical: ${s.physical}</span></div>
    <div class="medicine-card-stats"><span>${s.earliestExpiration ? 'Earliest: '+formatDate(s.earliestExpiration) : 'No valid expiry'}</span><span>${s.activeBatches} batch(es)</span></div>
  </button>`;
}

function renderMedicineDetail(m) {
  const s = medicineStock(m.medicineId); const status = medicineStatus(m);
  const tabs = [['overview','Overview'],['deliveries','Batch Deliveries'],['counts','Physical Count'],['writeoffs','Write-offs & Disposal'],['ledger','Complete Ledger'],['audit','Audit History']];
  return `<div class="medicine-header">
    <div><div class="medicine-id">${esc(m.medicineId)}</div><h2>${esc(m.genericName)} ${esc(m.strength||'')}</h2><p>${esc([m.brandName,m.dosageForm,m.route,m.category].filter(Boolean).join(' · '))}</p></div>
    <span class="inv-badge large ${stockClass(status)}">${esc(status)}</span>
  </div>
  <div class="medicine-metrics">
    ${[['Usable Stock',s.usable],['Physical Stock',s.physical],['Quarantined',s.quarantined],['Expired',s.expired],['Pending Disposal',s.pendingDisposal],['Low Threshold',m.lowStockThreshold||0],['Earliest Expiry',s.earliestExpiration?formatDate(s.earliestExpiration):'—'],['Active Batches',s.activeBatches]].map(x=>`<div><span>${esc(x[0])}</span><b>${x[1]}</b></div>`).join('')}
  </div>
  <div class="inventory-action-row">
    <button class="btn" onclick="openMedicineModal('${attr(m.medicineId)}')">Edit Medication</button>
    <button class="btn" onclick="toggleInventoryTracking('${attr(m.medicineId)}')">${m.inventoryTrackingEnabled?'Disable':'Enable'} Tracking</button>
    <button class="btn btn-primary" onclick="openDeliveryModal('${attr(m.medicineId)}')" ${m.inventoryTrackingEnabled?'':'disabled'}>Log Delivery</button>
    <button class="btn btn-danger" onclick="openWriteOffModal('${attr(m.medicineId)}')" ${s.physical>0?'':'disabled'}>Record Write-off</button>
  </div>
  <div class="detail-tabs">${tabs.map(t=>`<button class="${inventoryState.tab===t[0]?'active':''}" onclick="inventoryState.tab='${t[0]}';render()">${t[1]}</button>`).join('')}</div>
  <div class="inventory-tab-content">${renderInventoryTab(m)}</div>`;
}

function renderInventoryTab(m) {
  if (inventoryState.tab === 'deliveries') return renderDeliveryTab(m);
  if (inventoryState.tab === 'counts') return renderCountTab(m);
  if (inventoryState.tab === 'writeoffs') return renderWriteoffTab(m);
  if (inventoryState.tab === 'ledger') return renderLedgerTab(m);
  if (inventoryState.tab === 'audit') return renderAuditTab(m);
  return renderOverviewTab(m);
}

function renderOverviewTab(m) {
  const batches = activeBatchesForMedicine(m.medicineId, true);
  return `<div class="inventory-section"><h3>Active Batches — FEFO</h3>${batches.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Batch</th><th>Supplier</th><th>Delivery</th><th>Expiration</th><th>Physical</th><th>Usable</th><th>Quarantined</th><th>Status</th><th>Actions</th></tr></thead><tbody>${batches.map(b=>`<tr><td>${esc(b.batchNumber)}</td><td>${esc(b.supplier||'')}</td><td>${formatDate(b.deliveryDate)}</td><td>${formatDate(b.expirationDate)}</td><td>${Number(b.physicalQuantity||0)}</td><td>${batchUsableQuantity(b)}</td><td>${Number(b.quarantinedQuantity||0)}</td><td>${esc(batchDisplayStatus(b))}</td><td><button class="btn btn-small" onclick="toggleBatchQuarantine('${attr(b.batchId)}')">${Number(b.quarantinedQuantity||0)>0?'Release':'Quarantine'}</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="empty-state">No active batches. Log a delivery to create stock.</p>'}</div>
  <div class="inventory-section"><h3>Reorder Recommendation</h3><p>${reorderRecommendation(m)}</p></div>`;
}

function batchDisplayStatus(b) {
  if (b.status === 'Reversed') return 'Reversed';
  if (b.expirationDate && new Date(b.expirationDate) < new Date()) return 'Expired';
  if (Number(b.quarantinedQuantity||0) > 0 && batchUsableQuantity(b) === 0) return 'Quarantined';
  if (Number(b.pendingDisposalQuantity||0) > 0) return 'Pending Disposal';
  return 'Active';
}

function reorderRecommendation(m) {
  const s = medicineStock(m.medicineId);
  if (!m.inventoryTrackingEnabled) return 'Inventory tracking is disabled. The medicine remains available in RX Prescription.';
  if (s.usable <= Number(m.lowStockThreshold||0)) return `Reorder suggested: ${Number(m.reorderQuantity||0)} ${m.unit||'unit'}(s).`;
  return 'Stock is above the low-stock threshold.';
}

function renderDeliveryTab(m) {
  const rows = invCollection('MedicineDeliveries').filter(x=>x.medicineId===m.medicineId);
  return `<div class="section-head"><h3>Delivery Ledger</h3><div class="button-row"><button class="btn" onclick="printDeliveryLedger('${attr(m.medicineId)}')">Print Delivery Ledger</button><button class="btn btn-primary" onclick="openDeliveryModal('${attr(m.medicineId)}')">Log Delivery</button></div></div>${inventoryTable(rows,[['deliveryDate','Date'],['deliveryId','Delivery ID'],['invoiceNumber','Invoice'],['supplier','Supplier'],['batchNumber','Batch'],['expirationDate','Expiration'],['packageQuantity','Packages'],['quantityReceived','Total Pieces'],['remainingQuantity','Remaining Pieces'],['totalCost','Total Cost'],['status','Status']], r=>`<button class="btn btn-small" onclick="printInventoryTransaction('delivery','${attr(r.deliveryId)}')">Print</button> ${r.status==='Posted'?`<button class="btn btn-small btn-danger" onclick="reverseInventoryTransaction('delivery','${attr(r.deliveryId)}')">Reverse</button>`:''}`)}</div>`;
}

function renderDispensingTab(m) {
  const rows = invCollection('MedicineDispensing').filter(x=>x.medicineId===m.medicineId);
  return `<div class="section-head"><h3>Clinic Dispensing</h3><button class="btn btn-primary" onclick="openDispenseModal('${attr(m.medicineId)}')">Dispense Medicine</button></div>${inventoryTable(rows,[['dispensingDate','Date'],['dispensingId','ID'],['patientName','Patient'],['batchNumber','Batch'],['quantityDispensed','Quantity'],['dispensedBy','Dispensed By'],['status','Status']],r=>r.status==='Posted'?`<button class="btn btn-small btn-danger" onclick="reverseInventoryTransaction('dispensing','${attr(r.dispensingId)}')">Reverse</button>`:'')}</div>`;
}

function renderCountTab(m) {
  const rows = invCollection('MedicineAdjustments').filter(x=>x.medicineId===m.medicineId);
  return `<div class="section-head"><h3>Physical Count History</h3></div>${inventoryTable(rows,[['adjustmentDate','Date'],['adjustmentId','Adjustment ID'],['batchNumber','Batch'],['systemQuantity','System Qty'],['physicalCount','Physical Qty'],['difference','Difference'],['adjustmentClassification','Classification'],['approvedBy','Approved By'],['status','Status']],r=>`<button class="btn btn-small" onclick="printInventoryTransaction('adjustment','${attr(r.adjustmentId)}')">Print</button>`)}</div>`;
}

function renderWriteoffTab(m) {
  const rows = invCollection('MedicineWriteOffs').filter(x=>x.medicineId===m.medicineId);
  return `<div class="section-head"><h3>Write-offs and Disposal</h3><button class="btn btn-danger" onclick="openWriteOffModal('${attr(m.medicineId)}')">Record Write-off</button></div>${inventoryTable(rows,[['discoveredDate','Date'],['writeOffId','Write-off ID'],['batchNumber','Batch'],['quantity','Quantity'],['classification','Classification'],['approvedBy','Approved By'],['disposalMethod','Disposal'],['status','Status']],r=>`<button class="btn btn-small" onclick="printInventoryTransaction('writeoff','${attr(r.writeOffId)}')">Print</button> ${r.status==='Posted'?`<button class="btn btn-small btn-danger" onclick="reverseInventoryTransaction('writeoff','${attr(r.writeOffId)}')">Reverse</button>`:''}`)}</div>`;
}

function renderLedgerTab(m) {
  const rows = inventoryLedger().filter(x=>x.medicineId===m.medicineId);
  return `<div class="section-head"><h3>Complete Transaction Ledger</h3><button class="btn" onclick="printMedicineLedger('${attr(m.medicineId)}')">Print Ledger</button></div>${inventoryTable(rows,[['transactionDate','Date/Time'],['transactionId','Transaction'],['transactionType','Type'],['batchId','Batch'],['patientId','Patient'],['quantityIn','Qty In'],['quantityOut','Qty Out'],['runningUsableBalance','Usable'],['runningPhysicalBalance','Physical'],['responsibleUser','User'],['status','Status']],()=> '')}</div>`;
}

function renderAuditTab(m) {
  const rows = invCollection('InventoryAuditLog').filter(x=>x.recordId===m.medicineId || (x.newValue && x.newValue.medicineId===m.medicineId));
  return `<div class="section-head"><h3>Read-only Audit History</h3></div>${inventoryTable(rows,[['dateTime','Date/Time'],['user','User'],['action','Action'],['recordType','Record Type'],['recordId','Record ID'],['reason','Reason']],()=> '')}</div>`;
}

function inventoryTable(rows, columns, actions) {
  if (!rows.length) return '<p class="empty-state">No records found.</p>';
  return `<div class="table-wrap"><table class="data-table inventory-table"><thead><tr>${columns.map(c=>`<th>${esc(c[1])}</th>`).join('')}<th>Actions</th></tr></thead><tbody>${rows.map(r=>`<tr>${columns.map(c=>`<td>${formatInventoryCell(c[0],r[c[0]])}</td>`).join('')}<td>${actions(r)||''}</td></tr>`).join('')}</tbody></table></div>`;
}

function formatInventoryCell(key,value) {
  if (key.toLowerCase().includes('date') && value) return esc(formatDateTime(value));
  if (typeof value === 'number') return String(value);
  return esc(value === undefined || value === null ? '' : String(value));
}


function getMedicineSigOptions(m) {
  const options = Array.isArray(m && m.defaultSigOptions) ? m.defaultSigOptions : [];
  if (options.length) return options.map(v=>String(v||'').trim()).filter(Boolean);
  return String(m && m.defaultSig || '').split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
}

function medicineSigEditorHtml(m) {
  const options = getMedicineSigOptions(m);
  return `<div class="field medicine-sig-editor">
    <label>Default SIG / Directions</label>
    <div id="medicineSigList" class="medicine-sig-list">
      ${(options.length ? options : ['']).map((v,i)=>`<div class="medicine-sig-row">
        <input type="text" class="medicine-sig-input" value="${attr(v)}" placeholder="e.g. 1 tablet once a day" oninput="syncMedicineSigOptions()">
        <button type="button" class="btn btn-small btn-danger" onclick="removeMedicineSigOption(${i})">Remove</button>
      </div>`).join('')}
    </div>
    <input id="im_defaultSigOptions" type="hidden" value="">
    <button type="button" class="btn btn-small" onclick="addMedicineSigOption()">+ Add Direction</button>
    <small class="helper-text">These saved directions will appear in the Directions selector in Rx Prescription. The doctor can still edit the selected direction before adding it to the prescription.</small>
  </div>`;
}

function syncMedicineSigOptions() {
  const values=Array.from(document.querySelectorAll('#medicineSigList .medicine-sig-input'))
    .map(input=>String(input.value||'').trim()).filter(Boolean);
  const hidden=document.getElementById('im_defaultSigOptions');
  if(hidden) hidden.value=JSON.stringify(values);
}

function addMedicineSigOption() {
  const list=document.getElementById('medicineSigList');
  if(!list) return;
  const row=document.createElement('div');
  row.className='medicine-sig-row';
  row.innerHTML='<input type="text" class="medicine-sig-input" value="" placeholder="e.g. 1 tablet 2x a day" oninput="syncMedicineSigOptions()"><button type="button" class="btn btn-small btn-danger" onclick="this.parentElement.remove(); syncMedicineSigOptions()">Remove</button>';
  list.appendChild(row);
  syncMedicineSigOptions();
  const input=row.querySelector('input');
  if(input) input.focus();
}

function removeMedicineSigOption(index) {
  const rows=document.querySelectorAll('#medicineSigList .medicine-sig-row');
  if(rows[index]) rows[index].remove();
  syncMedicineSigOptions();
}

function readMedicineSigOptionsForSave() {
  const hidden=document.getElementById('im_defaultSigOptions');
  if(hidden && hidden.value) {
    try {
      const parsed=JSON.parse(hidden.value);
      if(Array.isArray(parsed)) return parsed.map(v=>String(v||'').trim()).filter(Boolean);
    } catch (_) {}
  }
  return Array.from(document.querySelectorAll('#medicineSigList .medicine-sig-input'))
    .map(input=>String(input.value||'').trim()).filter(Boolean);
}

function openMedicineModal(id='') {
  const existing = id ? inventoryMedicines().find(m=>m.medicineId===id) : null;
  const m = existing || { medicineId: medicineNextId(), inventoryTrackingEnabled:false, status:'Active', lowStockThreshold:10, reorderQuantity:30, expiryWarningDays:90, unitsPerPackage:1, unit:'tablet' };
  invModal('Medication Library Record', `<div class="form-grid-3">${invInput('Medicine ID','im_medicineId',m.medicineId,'text',true)}${invInput('Generic Name','im_genericName',m.genericName)}${invInput('Brand Name','im_brandName',m.brandName)}</div>
  <div class="form-grid-3">${invInput('Strength','im_strength',m.strength)}${invInput('Dosage Form','im_dosageForm',m.dosageForm)}${invInput('Route','im_route',m.route)}</div>
  <div class="form-grid-3">${invInput('Category','im_category',m.category)}${invInput('Packaging Type','im_packagingType',m.packagingType)}${invInput('Unit of Measurement','im_unit',m.unit)}</div>
  <div class="form-grid-3">${invInput('Units per Package','im_unitsPerPackage',m.unitsPerPackage,'number')}${invInput('Manufacturer','im_manufacturer',m.manufacturer)}${invInput('Default Supplier','im_defaultSupplier',m.defaultSupplier)}</div>
  <div class="form-grid-3">${invInput('Barcode / SKU','im_barcode',m.barcode)}${invInput('Low-stock Threshold','im_lowStockThreshold',m.lowStockThreshold,'number')}${invInput('Reorder Quantity','im_reorderQuantity',m.reorderQuantity,'number')}</div>
  <div class="form-grid-3">${invInput('Maximum Stock','im_maximumStock',m.maximumStock,'number')}${invInput('Expiry Warning Days','im_expiryWarningDays',m.expiryWarningDays,'number')}${invSelect('Status','im_status',m.status,['Active','Inactive'])}</div>
  ${medicineSigEditorHtml(m)}
  <div class="field">
    <label>Default Medication Times</label>
    <input id="im_defaultTimes" type="hidden" value="${attr(Array.isArray(m.defaultTimes)?m.defaultTimes.join(', '):(m.defaultTimes||''))}">
    <div class="inventory-time-setting">
      <button type="button" class="btn" onclick="openInventoryMedicineTimePicker('${attr(existing?existing.medicineId:'')}')">
        <span id="im_defaultTimesDisplay">${esc(Array.isArray(m.defaultTimes)&&m.defaultTimes.length?m.defaultTimes.join(' · '):(m.defaultTimes||'Select default times'))}</span>
      </button>
      <button type="button" class="btn" onclick="clearInventoryMedicineTimes()">Clear</button>
    </div>
    <small class="helper-text">These times will be automatically loaded when this medicine is selected in Rx Prescription.</small>
  </div>
  ${invTextarea('Storage Instructions','im_storageInstructions',m.storageInstructions)}
  <label class="check-item"><input id="im_tracking" type="checkbox" ${m.inventoryTrackingEnabled?'checked':''}> Track this medicine in clinic inventory</label>`,
  `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="saveMedicineRecord('${attr(existing?existing.medicineId:'')}')">Save Medicine</button>`);
}


function normalizeInventoryRxTime(v) {
  const s = String(v || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!s) return '';
  if (s === '12 PM' || s === '12 NOON' || s === 'NOON') return '12 NN';
  if (s === '12 AM' || s === 'MIDNIGHT') return '12 MN';
  return s.replace(/(\d)(AM|PM)$/, '$1 $2');
}

function getInventoryMedicineDraftTimes() {
  const el = document.getElementById('im_defaultTimes');
  if (!el) return [];
  return [...new Set(el.value.split(/[,;|\n]+/).map(normalizeInventoryRxTime).filter(Boolean))];
}

function setInventoryMedicineDraftTimes(times) {
  const normalized = [...new Set((times || []).map(normalizeInventoryRxTime).filter(Boolean))];
  const input = document.getElementById('im_defaultTimes');
  const display = document.getElementById('im_defaultTimesDisplay');
  if (input) input.value = normalized.join(', ');
  if (display) display.textContent = normalized.length ? normalized.join(' · ') : 'Select default times';
}

function openInventoryMedicineTimePicker() {
  const current = getInventoryMedicineDraftTimes();
  const existing = document.getElementById('inventoryMedicineTimePicker');
  if (existing) existing.remove();

  const html = `<div id="inventoryMedicineTimePicker" class="modal-backdrop inventory-time-backdrop" onclick="if(event.target===this) closeInventoryMedicineTimePicker()">
    <div class="modal inventory-time-modal">
      <div class="modal-head">
        <h2>Select Default Medication Time</h2>
        <button type="button" class="btn" onclick="closeInventoryMedicineTimePicker()">×</button>
      </div>
      <div class="modal-body">
        <p class="rx-time-help">Select every specific time this medicine should normally be taken. These selections will automatically appear in Rx Prescription.</p>
        <h3 class="section-title">AM / Morning</h3>
        <div class="rx-time-choice-grid">
          ${INVENTORY_RX_TIME_CHOICES.filter(t=>t.includes('AM')||t==='12 NN').map(t=>`<button type="button" class="rx-time-choice ${current.includes(t)?'selected':''}" data-time="${attr(t)}" onclick="toggleInventoryMedicineTimeChoice(this)">${current.includes(t)?'✓ ':''}${esc(t)}</button>`).join('')}
        </div>
        <h3 class="section-title">PM / Evening</h3>
        <div class="rx-time-choice-grid">
          ${INVENTORY_RX_TIME_CHOICES.filter(t=>t.includes('PM')||t==='12 MN').map(t=>`<button type="button" class="rx-time-choice ${current.includes(t)?'selected':''}" data-time="${attr(t)}" onclick="toggleInventoryMedicineTimeChoice(this)">${current.includes(t)?'✓ ':''}${esc(t)}</button>`).join('')}
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn" onclick="clearInventoryMedicineTimeChoices()">Clear</button>
        <button type="button" class="btn btn-primary" onclick="saveInventoryMedicineTimeChoices()">Done</button>
      </div>
    </div>
  </div>`;
  document.body.insertAdjacentHTML('beforeend', html);
}

function toggleInventoryMedicineTimeChoice(btn) {
  const selected = btn.classList.toggle('selected');
  btn.textContent = (selected ? '✓ ' : '') + btn.dataset.time;
}

function clearInventoryMedicineTimeChoices() {
  document.querySelectorAll('#inventoryMedicineTimePicker .rx-time-choice.selected').forEach(btn => {
    btn.classList.remove('selected');
    btn.textContent = btn.dataset.time;
  });
}

function saveInventoryMedicineTimeChoices() {
  const times = Array.from(document.querySelectorAll('#inventoryMedicineTimePicker .rx-time-choice.selected'))
    .map(btn => btn.dataset.time);
  setInventoryMedicineDraftTimes(times);
  closeInventoryMedicineTimePicker();
}

function closeInventoryMedicineTimePicker() {
  const modal = document.getElementById('inventoryMedicineTimePicker');
  if (modal) modal.remove();
}

function clearInventoryMedicineTimes() {
  setInventoryMedicineDraftTimes([]);
}

function saveMedicineRecord(existingId='') {
  syncMedicineSigOptions();
  const required = invVal('im_genericName'); if (!required) return invToast('Generic name is required.','error');
  const rows = inventoryMedicines(); const idx = rows.findIndex(x=>x.medicineId===(existingId||invVal('im_medicineId'))); const prev = idx>=0?rows[idx]:null;
  const now = new Date().toISOString();
  const m = Object.assign({}, prev||{}, {
    medicineId: invVal('im_medicineId'), genericName: required, brandName: invVal('im_brandName'), strength: invVal('im_strength'), dosageForm: invVal('im_dosageForm'),
    route: invVal('im_route'), category: invVal('im_category'), packagingType: invVal('im_packagingType'), unit: invVal('im_unit'), unitsPerPackage:Number(invVal('im_unitsPerPackage')||1),
    manufacturer: invVal('im_manufacturer'), defaultSupplier: invVal('im_defaultSupplier'), barcode: invVal('im_barcode'), defaultSig: readMedicineSigOptionsForSave().join('\n'), defaultSigOptions: readMedicineSigOptionsForSave(), defaultTimes: invVal('im_defaultTimes').split(/[,;|\n]+/).map(v => String(v || '').trim()).filter(Boolean),
    storageInstructions: invVal('im_storageInstructions'), inventoryTrackingEnabled: document.getElementById('im_tracking').checked,
    lowStockThreshold:Number(invVal('im_lowStockThreshold')||0), reorderQuantity:Number(invVal('im_reorderQuantity')||0), maximumStock:Number(invVal('im_maximumStock')||0),
    expiryWarningDays:Number(invVal('im_expiryWarningDays')||90), status: invVal('im_status')||'Active', createdAt: prev?prev.createdAt:now,
    createdBy: prev?prev.createdBy:(getSettings().doctorName||'Clinic User'), updatedAt:now, updatedBy:getSettings().doctorName||'Clinic User', syncStatus:'pending'
  });
  const duplicate = rows.find(x=>x.medicineId!==m.medicineId && [x.genericName,x.brandName,x.strength,x.dosageForm,x.route].map(v=>String(v||'').toLowerCase()).join('|') === [m.genericName,m.brandName,m.strength,m.dosageForm,m.route].map(v=>String(v||'').toLowerCase()).join('|'));
  if (duplicate && !confirm(`Possible duplicate of ${duplicate.medicineId}. Save anyway?`)) return;
  if (idx>=0) rows[idx]=m; else rows.unshift(m); saveInvCollection('MedicationLibrary',rows); queueInventoryRecord('MedicationLibrary',m); inventoryAudit(prev?'Medicine edited':'Medicine created','MedicationLibrary',m.medicineId,prev,m); inventoryState.selectedMedicineId=m.medicineId; closeModal(); render(); invToast('Medication Library record saved.','success'); autoUploadInventory();
}

function toggleInventoryTracking(id) {
  const rows=inventoryMedicines(); const i=rows.findIndex(x=>x.medicineId===id); if(i<0)return; const prev=Object.assign({},rows[i]); rows[i].inventoryTrackingEnabled=!rows[i].inventoryTrackingEnabled; rows[i].updatedAt=new Date().toISOString(); rows[i].syncStatus='pending'; saveInvCollection('MedicationLibrary',rows); queueInventoryRecord('MedicationLibrary',rows[i]); inventoryAudit(rows[i].inventoryTrackingEnabled?'Inventory tracking enabled':'Inventory tracking disabled','MedicationLibrary',id,prev,rows[i]); render(); autoUploadInventory();
}

function openDeliveryModal(medicineId) {
  const m=inventoryMedicines().find(x=>x.medicineId===medicineId); if(!m)return;
  const id=invNextId('DEL',invCollection('MedicineDeliveries'),'deliveryId'); const today=new Date().toISOString().slice(0,10);
  invModal('Log Medicine Delivery', `<div class="form-grid-3">${invInput('Delivery ID','id_deliveryId',id,'text',true)}${invInput('Medicine','id_medicine',`${m.genericName} ${m.strength}`,'text',true)}${invInput('Supplier','id_supplier',m.defaultSupplier)}</div>
  <div class="form-grid-3">${invInput('Supplier Contact','id_supplierContact','')}${invInput('Invoice Number','id_invoice','')}${invInput('Purchase Order Number','id_po','')}</div>
  <div class="form-grid-3">${invInput('Delivery Date','id_deliveryDate',today,'date')}${invInput('Batch / Lot Number','id_batchNumber','')}${invInput('Manufacturing Date','id_manufacturingDate','','date')}</div>
  <div class="form-grid-3">${invInput('Expiration Date','id_expirationDate','','date')}${invInput('Quantity Received (Packages / Boxes)','id_quantity','1','number')}${invInput('Units per Package (Pieces)','id_unitsPerPackage',m.unitsPerPackage||1,'number')}</div>
  <div class="form-grid-3">${invInput('Unit Cost (Per Piece)','id_unitCost','0','number')}${invInput('Received By','id_receivedBy',getSettings().doctorName)}${invInput('Checked By','id_checkedBy','')}</div>
  <div class="form-grid">${invInput('Storage Location','id_storage',inventorySettings().defaultStorageLocation)}${invInput('Reference Document','id_reference','')}</div>${invTextarea('Remarks','id_remarks','')}`,
  `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="postDelivery('${attr(medicineId)}')">Post Delivery</button>`);
}

function postDelivery(medicineId) {
  const qty=Number(invVal('id_quantity')); const units=Number(invVal('id_unitsPerPackage')||1); const total=qty*units;
  if(qty<=0)return invToast('Quantity must be greater than zero.','error');
  const exp=invVal('id_expirationDate'), mfg=invVal('id_manufacturingDate'), deliveryDate=invVal('id_deliveryDate');
  if(exp && mfg && new Date(exp)<=new Date(mfg))return invToast('Expiration date must be after manufacturing date.','error');
  if(exp && deliveryDate && new Date(exp)<=new Date(deliveryDate) && !confirm('Expiration date is not later than delivery date. Post with approval?'))return;
  const invoice=invVal('id_invoice'), batchNo=invVal('id_batchNumber');
  if(invCollection('MedicineDeliveries').some(d=>d.invoiceNumber===invoice&&d.batchNumber===batchNo&&d.status!=='Reversed'))return invToast('Duplicate invoice and batch combination detected.','error');
  const now=new Date().toISOString(); const batchId=createId('BAT'); const cost=Number(invVal('id_unitCost')||0);
  const batch={batchId,medicineId,batchNumber:batchNo,packageQuantity:qty,unitsPerPackage:units,supplier:invVal('id_supplier'),invoiceNumber:invoice,purchaseOrderNumber:invVal('id_po'),deliveryDate,manufacturingDate:mfg,expirationDate:exp,quantityReceived:total,physicalQuantity:total,quarantinedQuantity:0,pendingDisposalQuantity:0,writtenOffQuantity:0,unitCost:cost,totalCost:cost*total,storageLocation:invVal('id_storage'),status:'Active',createdAt:now,createdBy:getSettings().doctorName,syncStatus:'pending'};
  const delivery={deliveryId:invVal('id_deliveryId'),medicineId,batchId,batchNumber:batchNo,packageQuantity:qty,unitsPerPackage:units,supplier:invVal('id_supplier'),supplierContact:invVal('id_supplierContact'),invoiceNumber:invoice,purchaseOrderNumber:invVal('id_po'),deliveryDate,manufacturingDate:mfg,expirationDate:exp,quantityReceived:total,remainingQuantity:total,unitCost:cost,totalCost:cost*total,receivedBy:invVal('id_receivedBy'),checkedBy:invVal('id_checkedBy'),storageLocation:invVal('id_storage'),reference:invVal('id_reference'),remarks:invVal('id_remarks'),status:'Posted',createdAt:now,syncStatus:'pending'};
  const batches=inventoryBatches(); batches.unshift(batch); saveInvCollection('MedicineBatches',batches); const deliveries=invCollection('MedicineDeliveries'); deliveries.unshift(delivery); saveInvCollection('MedicineDeliveries',deliveries); queueInventoryRecord('MedicineBatches',batch); queueInventoryRecord('MedicineDeliveries',delivery); addLedger({transactionId:delivery.deliveryId,transactionType:'Delivery',medicineId,batchId,referenceNumber:invoice,quantityIn:total,usableStockEffect:total,physicalStockEffect:total,reason:'Medicine delivery',status:'Posted'}); inventoryAudit('Delivery recorded','MedicineDeliveries',delivery.deliveryId,null,delivery); closeModal(); render(); invToast('Delivery successfully posted.','success'); autoUploadInventory();
}

function openDispenseModal(medicineId) {
  const m=inventoryMedicines().find(x=>x.medicineId===medicineId); const batches=activeBatchesForMedicine(medicineId).filter(b=>batchUsableQuantity(b)>0); if(!batches.length)return invToast('No valid usable batch is available.','error');
  const patients=getPatients(); const id=invNextId('DSP',invCollection('MedicineDispensing'),'dispensingId');
  invModal('Dispense from Clinic Inventory', `<div class="form-grid-3">${invInput('Dispensing ID','dp_id',id,'text',true)}${invSelect('Patient','dp_patientId','',patients.map(p=>({value:p.id,label:p.name})))}${invInput('Medicine','dp_medicine',`${m.genericName} ${m.strength}`,'text',true)}</div>
  <div class="form-grid-3">${invSelect('Batch (FEFO)','dp_batchId',batches[0].batchId,batches.map(b=>({value:b.batchId,label:`${b.batchNumber} · Exp ${b.expirationDate} · ${batchUsableQuantity(b)} available`})))}${invInput('Quantity Prescribed','dp_prescribed','1','number')}${invInput('Quantity Dispensed','dp_quantity','1','number')}</div>
  <div class="form-grid-3">${invInput('Dosage Instructions','dp_dosage',m.defaultSig)}${invInput('Dispensed By','dp_by',getSettings().doctorName)}${invInput('Date and Time','dp_date',new Date().toISOString().slice(0,16),'datetime-local')}</div>${invTextarea('Remarks','dp_remarks','')}`,
  `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="postDispensing('${attr(medicineId)}')">Post Dispensing</button>`);
}

function postDispensing(medicineId) {
  const batchId=invVal('dp_batchId'); const qty=Number(invVal('dp_quantity')); const batches=inventoryBatches(); const i=batches.findIndex(b=>b.batchId===batchId); if(i<0)return invToast('Batch not found.','error');
  const usable=batchUsableQuantity(batches[i]); if(qty<=0||qty>usable)return invToast(`Quantity must be between 1 and ${usable}.`,'error');
  const patients=getPatients(); const p=patients.find(x=>x.id===invVal('dp_patientId'));
  batches[i].physicalQuantity=Number(batches[i].physicalQuantity)-qty; batches[i].updatedAt=new Date().toISOString(); batches[i].syncStatus='pending'; saveInvCollection('MedicineBatches',batches); queueInventoryRecord('MedicineBatches',batches[i]);
  const rec={dispensingId:invVal('dp_id'),patientId:p?p.id:'',patientName:p?p.name:'',consultationId:'',prescriptionId:'',prescriptionItemId:'',medicineId,batchId,batchNumber:batches[i].batchNumber,batchExpiration:batches[i].expirationDate,quantityPrescribed:Number(invVal('dp_prescribed')||0),quantityDispensed:qty,unit:(inventoryMedicines().find(m=>m.medicineId===medicineId)||{}).unit||'unit',dosageInstructions:invVal('dp_dosage'),frequency:'',duration:'',prescribedBy:getSettings().doctorName,dispensedBy:invVal('dp_by'),dispensingDate:new Date(invVal('dp_date')).toISOString(),remarks:invVal('dp_remarks'),status:'Posted',createdAt:new Date().toISOString(),syncStatus:'pending'};
  const rows=invCollection('MedicineDispensing'); rows.unshift(rec); saveInvCollection('MedicineDispensing',rows); queueInventoryRecord('MedicineDispensing',rec); addLedger({transactionId:rec.dispensingId,transactionType:'Clinic Dispensing',medicineId,batchId,patientId:rec.patientId,quantityOut:qty,usableStockEffect:-qty,physicalStockEffect:-qty,reason:rec.remarks,status:'Posted'}); inventoryAudit('Dispensing posted','MedicineDispensing',rec.dispensingId,null,rec); closeModal(); render(); invToast('Medicine successfully dispensed.','success'); autoUploadInventory();
}


let bulkPhysicalCountRows = [];

function buildBulkPhysicalCountRows() {
  const medicines = inventoryMedicines().filter(m => m.status === 'Active');
  const batches = inventoryBatches().filter(b => b.status !== 'Reversed');
  const rows = [];
  medicines.forEach(m => {
    const medicineBatches = batches.filter(b => b.medicineId === m.medicineId);
    if (!medicineBatches.length) {
      rows.push({
        key: `${m.medicineId}::OPENING`, medicineId:m.medicineId,
        medicineName:[m.genericName,m.brandName?`(${m.brandName})`:'',m.strength].filter(Boolean).join(' '),
        unit:m.unit||'unit', batchId:'', batchNumber:'', expirationDate:'',
        storageLocation:inventorySettings().defaultStorageLocation, systemQuantity:0, physicalCount:'', isOpeningRow:true
      });
      return;
    }
    medicineBatches.forEach(b => rows.push({
      key:`${m.medicineId}::${b.batchId}`, medicineId:m.medicineId,
      medicineName:[m.genericName,m.brandName?`(${m.brandName})`:'',m.strength].filter(Boolean).join(' '),
      unit:m.unit||'unit', batchId:b.batchId, batchNumber:b.batchNumber||'', expirationDate:b.expirationDate||'',
      storageLocation:b.storageLocation||inventorySettings().defaultStorageLocation,
      systemQuantity:Number(b.physicalQuantity||0), physicalCount:'', isOpeningRow:false
    }));
  });
  return rows;
}

function openBulkPhysicalCount() {
  bulkPhysicalCountRows = buildBulkPhysicalCountRows();
  if (!bulkPhysicalCountRows.length) return invToast('No medicines are available for physical count.','error');
  const sessionId=invNextId('PCS',invCollection('PhysicalCountSessions'),'countSessionId');
  const body=`<div class="bulk-count-meta form-grid-3">
    ${invInput('Count Session ID','bpc_sessionId',sessionId,'text',true)}
    ${invSelect('Count Type','bpc_type','Opening Inventory Count',['Opening Inventory Count','Physical Inventory Reconciliation','Monthly Inventory Count','Quarterly Inventory Count','Annual Inventory Count','Surprise Audit','Incident Investigation','Recount','Other'])}
    ${invInput('Count Date','bpc_date',new Date().toISOString().slice(0,10),'date')}
  </div>
  <div class="form-grid-3">${invInput('Counted By','bpc_countedBy',(getCurrentUser()||{}).fullName||getSettings().doctorName||'')}${invInput('Verified By','bpc_verifiedBy','')}${invInput('Approved By','bpc_approvedBy','')}</div>
  <div class="form-grid-3">${invInput('Reference Audit Code','bpc_reference','')}<div class="field bulk-count-blind"><label>Count Option</label><label class="check-item"><input id="bpc_blind" type="checkbox" ${inventorySettings().blindCountDefault?'checked':''} onchange="toggleBulkPhysicalBlindCount()"> Hide system quantity during count</label></div><div class="field"><label>Included Rows</label><div id="bpc_row_count" class="bulk-count-row-count">${bulkPhysicalCountRows.length}</div></div></div>
  <div class="bulk-count-help">All active medicines are included. Medicines without an existing stock batch can be entered as opening inventory. Remove only the rows you do not want included in this count.</div>
  <div class="bulk-count-table-wrap" id="bpc_table_mount">${renderBulkPhysicalCountTable()}</div>${invTextarea('Count Notes / Justification','bpc_notes','')}`;
  invModal('Physical Count',body,`<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="postBulkPhysicalCount()">Post Physical Count</button>`);
  const modal=document.querySelector('.inventory-modal'); if(modal)modal.classList.add('bulk-physical-count-modal');
}

function renderBulkPhysicalCountTable() {
  if(!bulkPhysicalCountRows.length)return '<p class="empty-state">No medicines remain in this count.</p>';
  const blind=!!(document.getElementById('bpc_blind')&&document.getElementById('bpc_blind').checked);
  return `<table class="data-table bulk-count-table"><thead><tr><th>Medicine</th><th>Batch / Opening Ref.</th><th>Expiry</th><th class="bpc-system-col" ${blind?'style="display:none"':''}>System Qty</th><th>Physical Count</th><th>Difference</th><th></th></tr></thead><tbody>${bulkPhysicalCountRows.map((r,i)=>`<tr>
    <td><b>${esc(r.medicineName)}</b><small>${esc(r.unit)}${r.isOpeningRow?' · No stock record yet':''}</small></td>
    <td>${r.isOpeningRow?`<input class="bulk-count-meta-input" value="${attr(r.batchNumber)}" placeholder="Optional batch/lot" oninput="bulkPhysicalCountRows[${i}].batchNumber=this.value">`:esc(r.batchNumber||'—')}</td>
    <td>${r.isOpeningRow?`<input class="bulk-count-meta-input" type="date" value="${attr(r.expirationDate)}" oninput="bulkPhysicalCountRows[${i}].expirationDate=this.value">`:(r.expirationDate?formatDate(r.expirationDate):'—')}</td>
    <td class="bpc-system-col" ${blind?'style="display:none"':''}>${r.systemQuantity}</td>
    <td><input class="bulk-count-input" type="number" min="0" step="1" value="${attr(r.physicalCount)}" placeholder="Count" oninput="updateBulkPhysicalCount(${i},this.value)"></td>
    <td><span id="bpc_diff_${i}" class="bulk-count-diff">${bulkCountDifferenceText(r)}</span></td>
    <td><button class="btn btn-small btn-danger" onclick="removeBulkPhysicalCountRow(${i})">Remove</button></td></tr>`).join('')}</tbody></table>`;
}
function bulkCountDifferenceText(row){if(row.physicalCount===''||row.physicalCount===null||row.physicalCount===undefined)return '—';const n=Number(row.physicalCount)-Number(row.systemQuantity||0);return n>0?`+${n}`:String(n);}
function updateBulkPhysicalCount(index,value){if(!bulkPhysicalCountRows[index])return;bulkPhysicalCountRows[index].physicalCount=value;const el=document.getElementById(`bpc_diff_${index}`);if(el)el.textContent=bulkCountDifferenceText(bulkPhysicalCountRows[index]);}
function removeBulkPhysicalCountRow(index){if(!bulkPhysicalCountRows[index])return;bulkPhysicalCountRows.splice(index,1);const mount=document.getElementById('bpc_table_mount');if(mount)mount.innerHTML=renderBulkPhysicalCountTable();const count=document.getElementById('bpc_row_count');if(count)count.textContent=bulkPhysicalCountRows.length;}
function toggleBulkPhysicalBlindCount(){document.querySelectorAll('.bpc-system-col').forEach(el=>{el.style.display=document.getElementById('bpc_blind').checked?'none':'';});}

function postBulkPhysicalCount() {
  if(!bulkPhysicalCountRows.length)return invToast('No medicines are included in this physical count.','error');
  const missing=bulkPhysicalCountRows.find(r=>r.physicalCount===''||!Number.isFinite(Number(r.physicalCount))||Number(r.physicalCount)<0);
  if(missing)return invToast(`Enter a physical count for ${missing.medicineName}.`,'error');
  const countType=invVal('bpc_type'); const openingMode=countType==='Opening Inventory Count';
  const hasDifference=bulkPhysicalCountRows.some(r=>Number(r.physicalCount)!==Number(r.systemQuantity||0));
  const notes=invVal('bpc_notes').trim(); if(hasDifference&&!openingMode&&!notes)return invToast('Count Notes / Justification is required when there is a reconciliation discrepancy.','error');
  const now=new Date().toISOString(), sessionId=invVal('bpc_sessionId');
  const session={countSessionId:sessionId,countTitle:`${countType} - Complete Inventory`,countType,scope:'Selected Medication Library',countDate:invVal('bpc_date')||now.slice(0,10),startTime:now,endTime:now,storageLocation:'Multiple / Clinic Inventory',leadAuditor:getSettings().doctorName||'',countedBy:invVal('bpc_countedBy'),verifiedBy:invVal('bpc_verifiedBy'),approvedBy:invVal('bpc_approvedBy'),referenceCode:invVal('bpc_reference'),blindCountEnabled:!!document.getElementById('bpc_blind').checked,status:'Posted',notes,syncStatus:'pending'};
  const medicines=inventoryMedicines(); const batches=inventoryBatches(); const countItems=invCollection('PhysicalCountItems'); const adjustments=invCollection('MedicineAdjustments'); const changedBatches=[]; const changedMedicines=[]; let differences=0;
  bulkPhysicalCountRows.forEach(r=>{
    let i=r.batchId?batches.findIndex(b=>b.batchId===r.batchId):-1;
    if(i<0){
      const physical=Number(r.physicalCount); const batchId=createId('BAT');
      const newBatch={batchId,medicineId:r.medicineId,batchNumber:r.batchNumber||`OPEN-${session.countDate.replaceAll('-','')}`,supplier:'',invoiceNumber:'',purchaseOrderNumber:'',deliveryDate:session.countDate,manufacturingDate:'',expirationDate:r.expirationDate||'',packageQuantity:physical,unitsPerPackage:1,quantityReceived:physical,physicalQuantity:0,usableQuantity:0,quarantinedQuantity:0,pendingDisposalQuantity:0,writtenOffQuantity:0,unitCost:0,totalCost:0,storageLocation:r.storageLocation||inventorySettings().defaultStorageLocation,status:'Active',createdAt:now,createdBy:session.countedBy||getSettings().doctorName,updatedAt:now,syncStatus:'pending'};
      batches.push(newBatch); i=batches.length-1; r.batchId=batchId;
    }
    const system=Number(batches[i].physicalQuantity||0),physical=Number(r.physicalCount),difference=physical-system; if(difference!==0)differences++;
    const isOpening=openingMode&&(r.isOpeningRow||system===0);
    const classification=isOpening?'Opening Inventory':difference>0?'Excess Found':difference<0?'Shortage Found':'Matched';
    const countItem={countItemId:createId('PCI'),countSessionId:sessionId,medicineId:r.medicineId,batchId:batches[i].batchId,systemQuantity:system,firstPhysicalCount:physical,recountQuantity:'',finalAcceptedCount:physical,difference,classification,recountRequired:false,verificationStatus:'Posted',notes,syncStatus:'pending'}; countItems.unshift(countItem);queueInventoryRecord('PhysicalCountItems',countItem);
    const adjustment={adjustmentId:invNextId('ADJ',adjustments,'adjustmentId'),countSessionId:sessionId,medicineId:r.medicineId,batchId:batches[i].batchId,batchNumber:batches[i].batchNumber,systemQuantity:system,physicalCount:physical,difference,adjustmentDirection:difference>0?'Positive':difference<0?'Negative':'Matched',adjustmentQuantity:Math.abs(difference),adjustmentClassification:isOpening?'Opening Balance Correction':'Physical Count Reconciliation',auditorName:getSettings().doctorName||'',auditorDesignation:'',verifiedBy:session.verifiedBy,approvedBy:session.approvedBy,auditReferenceCode:session.referenceCode,justification:notes||(isOpening?'Opening inventory physical count.':'Physical count matched system quantity.'),investigationNote:'',supportingReference:'',adjustmentDate:now,status:'Posted',createdAt:now,createdBy:session.countedBy||getSettings().doctorName||'',syncStatus:'pending'}; adjustments.unshift(adjustment);queueInventoryRecord('MedicineAdjustments',adjustment);
    batches[i].physicalQuantity=physical;batches[i].usableQuantity=physical;batches[i].updatedAt=now;batches[i].syncStatus='pending';changedBatches.push(batches[i]);
    const mi=medicines.findIndex(m=>m.medicineId===r.medicineId); if(mi>=0&&!medicines[mi].inventoryTrackingEnabled){medicines[mi].inventoryTrackingEnabled=true;medicines[mi].updatedAt=now;medicines[mi].syncStatus='pending';changedMedicines.push(medicines[mi]);}
    if(difference!==0)addLedger({transactionId:adjustment.adjustmentId,transactionType:isOpening?'Opening Balance':'Physical Count Reconciliation',medicineId:r.medicineId,batchId:batches[i].batchId,quantityIn:difference>0?difference:0,quantityOut:difference<0?Math.abs(difference):0,usableStockEffect:difference,physicalStockEffect:difference,auditor:adjustment.auditorName,reason:adjustment.justification,status:'Posted'});
    inventoryAudit(isOpening?'Opening inventory posted':'Reconciliation approved','MedicineAdjustments',adjustment.adjustmentId,{systemQuantity:system},{physicalCount:physical,difference},adjustment.justification);
  });
  saveInvCollection('MedicationLibrary',medicines);saveInvCollection('MedicineBatches',batches);saveInvCollection('PhysicalCountItems',countItems);saveInvCollection('MedicineAdjustments',adjustments);const sessions=invCollection('PhysicalCountSessions');sessions.unshift(session);saveInvCollection('PhysicalCountSessions',sessions);queueInventoryRecord('PhysicalCountSessions',session);changedBatches.forEach(b=>queueInventoryRecord('MedicineBatches',b));changedMedicines.forEach(m=>queueInventoryRecord('MedicationLibrary',m));closeModal();render();invToast(openingMode?'Opening inventory count posted successfully.':differences?`Physical count posted with ${differences} discrepancy row(s).`:'Physical count completed. All counted rows matched.','success');autoUploadInventory();
}

function openPhysicalCountModal(medicineId) {
  const m=inventoryMedicines().find(x=>x.medicineId===medicineId); const batches=inventoryBatches().filter(b=>b.medicineId===medicineId&&b.status!=='Reversed'); if(!batches.length)return invToast('No batch exists for this medicine.','error');
  const sessionId=invNextId('PCS',invCollection('PhysicalCountSessions'),'countSessionId');
  invModal('Physical Count Reconciliation', `<div class="form-grid-3">${invInput('Count Session ID','pc_sessionId',sessionId,'text',true)}${invSelect('Count Type','pc_type','Routine Physical Count',['Routine Physical Count','Monthly Inventory Count','Quarterly Inventory Count','Annual Inventory Count','Surprise Audit','Incident Investigation','Recount','Other'])}${invSelect('Batch','pc_batchId',batches[0].batchId,batches.map(b=>({value:b.batchId,label:`${b.batchNumber} · ${Number(b.physicalQuantity||0)} system qty`})) )}</div>
  <div class="form-grid-3">${invInput('Physical Count','pc_count','','number')}${invInput('Lead Auditor','pc_auditor',getSettings().doctorName)}${invInput('Counted By','pc_countedBy','')}</div>
  <div class="form-grid-3">${invInput('Verified By','pc_verifiedBy','')}${invInput('Approved By','pc_approvedBy','')}${invInput('Reference Audit Code','pc_reference','')}</div>
  ${invSelect('Reason Classification','pc_classification','Physical Count Reconciliation',['Physical Count Reconciliation','Excess Stock Found','Missing Stock','Spoilage','Contamination','Damaged Packaging','Expired Medicine','Incorrect Delivery Entry','Incorrect Dispensing Entry','Opening Balance Correction','Manual Data Entry Correction','Other'])}${invTextarea('Mandatory Justification','pc_justification','')}
  <label class="check-item"><input id="pc_blind" type="checkbox" ${inventorySettings().blindCountDefault?'checked':''}> Hide system quantity during physical count</label>`,
  `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="postPhysicalCount('${attr(medicineId)}')">Post Reconciliation</button>`);
}

function postPhysicalCount(medicineId) {
  const batchId=invVal('pc_batchId'), physical=Number(invVal('pc_count')), justification=invVal('pc_justification').trim(); if(!Number.isFinite(physical)||physical<0)return invToast('Enter a valid physical count.','error'); if(!justification)return invToast('Justification is mandatory.','error');
  const batches=inventoryBatches(); const i=batches.findIndex(b=>b.batchId===batchId); if(i<0)return; const system=Number(batches[i].physicalQuantity||0), difference=physical-system; const sessionId=invVal('pc_sessionId'); const now=new Date().toISOString();
  const session={countSessionId:sessionId,countTitle:`${invVal('pc_type')} - ${medicineId}`,countType:invVal('pc_type'),scope:'Specific Batch',countDate:now.slice(0,10),startTime:now,endTime:now,storageLocation:batches[i].storageLocation,leadAuditor:invVal('pc_auditor'),countedBy:invVal('pc_countedBy'),verifiedBy:invVal('pc_verifiedBy'),approvedBy:invVal('pc_approvedBy'),referenceCode:invVal('pc_reference'),blindCountEnabled:document.getElementById('pc_blind').checked,status:'Posted',notes:justification,syncStatus:'pending'};
  const adjustment={adjustmentId:invNextId('ADJ',invCollection('MedicineAdjustments'),'adjustmentId'),countSessionId:sessionId,medicineId,batchId,batchNumber:batches[i].batchNumber,systemQuantity:system,physicalCount:physical,difference,adjustmentDirection:difference>0?'Positive':difference<0?'Negative':'Matched',adjustmentQuantity:Math.abs(difference),adjustmentClassification:invVal('pc_classification'),auditorName:invVal('pc_auditor'),auditorDesignation:'',verifiedBy:invVal('pc_verifiedBy'),approvedBy:invVal('pc_approvedBy'),auditReferenceCode:invVal('pc_reference'),justification,investigationNote:'',supportingReference:'',adjustmentDate:now,status:'Posted',createdAt:now,createdBy:getSettings().doctorName,syncStatus:'pending'};
  batches[i].physicalQuantity=physical; batches[i].updatedAt=now; batches[i].syncStatus='pending'; saveInvCollection('MedicineBatches',batches);
  const ss=invCollection('PhysicalCountSessions'); ss.unshift(session); saveInvCollection('PhysicalCountSessions',ss); const aa=invCollection('MedicineAdjustments'); aa.unshift(adjustment); saveInvCollection('MedicineAdjustments',aa);
  queueInventoryRecord('MedicineBatches',batches[i]); queueInventoryRecord('PhysicalCountSessions',session); queueInventoryRecord('MedicineAdjustments',adjustment); if(difference!==0)addLedger({transactionId:adjustment.adjustmentId,transactionType:'Physical Count Reconciliation',medicineId,batchId,quantityIn:difference>0?difference:0,quantityOut:difference<0?Math.abs(difference):0,usableStockEffect:difference,physicalStockEffect:difference,auditor:adjustment.auditorName,reason:justification,status:'Posted'}); inventoryAudit('Reconciliation approved','MedicineAdjustments',adjustment.adjustmentId,{systemQuantity:system},{physicalCount:physical,difference},justification); closeModal(); render(); invToast(difference===0?'Physical count matched.':'Inventory adjustment posted.','success'); autoUploadInventory();
}

function openWriteOffModal(medicineId) {
  const m=inventoryMedicines().find(x=>x.medicineId===medicineId); const batches=inventoryBatches().filter(b=>b.medicineId===medicineId&&Number(b.physicalQuantity||0)>0&&b.status!=='Reversed'); if(!batches.length)return invToast('No physical stock is available.','error'); const id=invNextId('WOF',invCollection('MedicineWriteOffs'),'writeOffId');
  invModal('Auditable Write-off', `<div class="form-grid-3">${invInput('Write-off ID','wo_id',id,'text',true)}${invSelect('Batch','wo_batchId',batches[0].batchId,batches.map(b=>({value:b.batchId,label:`${b.batchNumber} · ${b.physicalQuantity} physical`})))}${invInput('Quantity','wo_quantity','1','number')}</div>
  <div class="form-grid-3">${invSelect('Classification','wo_classification','Expired Medicine',['Expired Medicine','Spoiled Medicine','Contaminated Medicine','Damaged Packaging','Crushed Tablets','Broken Bottle','Leaking Container','Temperature Exposure','Improper Storage','Manufacturer Recall','Patient Return Not Suitable for Reuse','Theft','Confirmed Loss','Missing Stock','Disposal','Other'])}${invInput('Incident Date','wo_incidentDate',new Date().toISOString().slice(0,10),'date')}${invInput('Discovered Date','wo_discoveredDate',new Date().toISOString().slice(0,10),'date')}</div>
  <div class="form-grid-3">${invInput('Requested By','wo_requestedBy',getSettings().doctorName)}${invInput('Verified By','wo_verifiedBy','')}${invInput('Approved By','wo_approvedBy','')}</div>
  <div class="form-grid-3">${invInput('Witnessed By','wo_witnessedBy','')}${invInput('Reference Code','wo_reference','')}${invSelect('Disposal Method','wo_disposalMethod','Pharmaceutical Waste Bin',['Authorized Medical Waste Collection','Pharmaceutical Waste Bin','Supplier Return','Manufacturer Recall Return','Approved Destruction','Other Authorized Method'])}</div>
  ${invTextarea('Detailed Justification','wo_justification','')}${invTextarea('Remarks','wo_remarks','')}
  <label class="check-item"><input id="wo_confirm" type="checkbox"> I confirm that the listed medicine quantity is no longer suitable for clinical dispensing and that the write-off information is accurate.</label>`,
  `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-danger" onclick="postWriteOff('${attr(medicineId)}')">Post Write-off</button>`);
}

function postWriteOff(medicineId) {
  if(!document.getElementById('wo_confirm').checked)return invToast('Please confirm the write-off statement.','error'); const justification=invVal('wo_justification').trim(); if(!justification)return invToast('Detailed justification is required.','error');
  const qty=Number(invVal('wo_quantity')), batchId=invVal('wo_batchId'), batches=inventoryBatches(), i=batches.findIndex(b=>b.batchId===batchId); if(i<0)return; if(qty<=0||qty>Number(batches[i].physicalQuantity||0))return invToast('Write-off quantity exceeds the batch balance.','error');
  const now=new Date().toISOString(); const rec={writeOffId:invVal('wo_id'),medicineId,batchId,batchNumber:batches[i].batchNumber,expirationDate:batches[i].expirationDate,currentBatchBalance:Number(batches[i].physicalQuantity||0),quantity:qty,unit:(inventoryMedicines().find(m=>m.medicineId===medicineId)||{}).unit||'unit',classification:invVal('wo_classification'),incidentDate:invVal('wo_incidentDate'),discoveredDate:invVal('wo_discoveredDate'),storageLocation:batches[i].storageLocation,justification,requestedBy:invVal('wo_requestedBy'),verifiedBy:invVal('wo_verifiedBy'),approvedBy:invVal('wo_approvedBy'),witnessedBy:invVal('wo_witnessedBy'),referenceCode:invVal('wo_reference'),incidentReportNumber:'',supportingDocument:'',disposalMethod:invVal('wo_disposalMethod'),disposalDate:now.slice(0,10),disposalPerformedBy:invVal('wo_requestedBy'),remarks:invVal('wo_remarks'),status:'Posted',createdAt:now,syncStatus:'pending'};
  batches[i].physicalQuantity=Number(batches[i].physicalQuantity)-qty; batches[i].writtenOffQuantity=Number(batches[i].writtenOffQuantity||0)+qty; batches[i].updatedAt=now; batches[i].syncStatus='pending'; saveInvCollection('MedicineBatches',batches); const rows=invCollection('MedicineWriteOffs'); rows.unshift(rec); saveInvCollection('MedicineWriteOffs',rows); queueInventoryRecord('MedicineBatches',batches[i]); queueInventoryRecord('MedicineWriteOffs',rec); addLedger({transactionId:rec.writeOffId,transactionType:'Write-off',medicineId,batchId,referenceNumber:rec.referenceCode,quantityOut:qty,usableStockEffect:-qty,physicalStockEffect:-qty,reason:justification,auditor:rec.verifiedBy,status:'Posted'}); inventoryAudit('Write-off posted','MedicineWriteOffs',rec.writeOffId,null,rec,justification); closeModal(); render(); invToast('Write-off posted and stock updated.','success'); autoUploadInventory();
}

function toggleBatchQuarantine(batchId) {
  const batches=inventoryBatches(); const i=batches.findIndex(b=>b.batchId===batchId); if(i<0)return; const previous=Object.assign({},batches[i]); const qty=Number(batches[i].physicalQuantity||0); if(Number(batches[i].quarantinedQuantity||0)>0){batches[i].quarantinedQuantity=0; batches[i].status='Active'; addLedger({transactionId:createId('QREL'),transactionType:'Quarantine Release',medicineId:batches[i].medicineId,batchId,usableStockEffect:qty,physicalStockEffect:0,reason:'Released back to usable stock'}); inventoryAudit('Quarantine released','MedicineBatches',batchId,previous,batches[i]);}else{const reason=prompt('Reason for quarantine:','Pending inspection'); if(reason===null)return; batches[i].quarantinedQuantity=qty; batches[i].status='Quarantined'; addLedger({transactionId:createId('QUA'),transactionType:'Quarantine',medicineId:batches[i].medicineId,batchId,usableStockEffect:-qty,physicalStockEffect:0,reason}); inventoryAudit('Medicine quarantined','MedicineBatches',batchId,previous,batches[i],reason);} batches[i].updatedAt=new Date().toISOString(); batches[i].syncStatus='pending'; saveInvCollection('MedicineBatches',batches); queueInventoryRecord('MedicineBatches',batches[i]); render(); autoUploadInventory();
}

function reverseInventoryTransaction(type,id) {
  if(!confirm('Reverse this posted transaction? The original record will remain and a reversal entry will be created.'))return;
  const map={delivery:['MedicineDeliveries','deliveryId'],dispensing:['MedicineDispensing','dispensingId'],writeoff:['MedicineWriteOffs','writeOffId']}; const cfg=map[type]; if(!cfg)return; const rows=invCollection(cfg[0]); const i=rows.findIndex(r=>r[cfg[1]]===id); if(i<0||rows[i].status==='Reversed')return; const rec=rows[i]; const batches=inventoryBatches(); const bi=batches.findIndex(b=>b.batchId===rec.batchId); if(bi<0)return invToast('Affected batch was not found.','error'); let delta=0;
  if(type==='delivery'){delta=-Number(rec.quantityReceived||0); if(Number(batches[bi].physicalQuantity||0)+delta<0)return invToast('Cannot reverse delivery because stock has already been consumed.','error');}
  if(type==='dispensing'||type==='writeoff')delta=Number(type==='dispensing'?rec.quantityDispensed:rec.quantity);
  batches[bi].physicalQuantity=Number(batches[bi].physicalQuantity||0)+delta; batches[bi].updatedAt=new Date().toISOString(); batches[bi].syncStatus='pending'; rows[i].status='Reversed'; rows[i].reversedAt=new Date().toISOString(); rows[i].syncStatus='pending'; saveInvCollection('MedicineBatches',batches); saveInvCollection(cfg[0],rows);
  const reversals=invCollection('TransactionReversals'); const rev={reversalId:invNextId('REV',reversals,'reversalId'),originalTransactionId:id,originalTransactionType:type,reversalReason:'Authorized correction',requestedBy:getSettings().doctorName,authorizedBy:getSettings().doctorName,referenceCode:'',reversalDate:new Date().toISOString(),notes:'',status:'Posted',syncStatus:'pending'}; reversals.unshift(rev); saveInvCollection('TransactionReversals',reversals); queueInventoryRecord('MedicineBatches',batches[bi]); queueInventoryRecord(cfg[0],rows[i]); queueInventoryRecord('TransactionReversals',rev); addLedger({transactionId:rev.reversalId,transactionType:'Reversal',medicineId:batches[bi].medicineId,batchId:rec.batchId,quantityIn:delta>0?delta:0,quantityOut:delta<0?Math.abs(delta):0,usableStockEffect:delta,physicalStockEffect:delta,originalTransactionId:id,reason:rev.reversalReason,status:'Posted'}); inventoryAudit('Transaction reversed','TransactionReversals',rev.reversalId,rec,rev); render(); invToast('Transaction reversed.','success'); autoUploadInventory();
}

function openInventoryReport() {
  const options = [
    ['stock','Current Medicine Stock Report'],['physical','Physical Stock Report'],['usable','Usable Stock Report'],['library','Medication Library Report'],
    ['batches','Active Batch Report'],['deliveries','Delivery Report'],['dispensing','Dispensing Report'],['counts','Physical Count Session Report'],
    ['adjustments','Adjustment Report'],['writeoffs','Write-off Report'],['disposals','Disposal Report'],['quarantine','Quarantine Report'],
    ['expiration','Expiration Report'],['low','Low-Stock Report'],['out','Out-of-Stock Report'],['ledger','Complete Inventory Ledger'],
    ['audit','Audit Trail Report'],['reversals','Reversal Report']
  ];
  invModal('Generate Inventory Report', `${invSelect('Report Type','ir_type','stock',options.map(x=>({value:x[0],label:x[1]})))}<div class="form-grid-3">${invInput('Date From','ir_from','','date')}${invInput('Date To','ir_to','','date')}${invSelect('Medicine','ir_medicine','', [{value:'',label:'All Medicines'}].concat(inventoryMedicines().map(m=>({value:m.medicineId,label:`${m.genericName} ${m.strength}`}))))}</div>`, `<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="generateInventoryReport()">Generate Report</button>`);
}

function generateInventoryReport() {
  const type=invVal('ir_type'), from=invVal('ir_from'), to=invVal('ir_to'), medicineId=invVal('ir_medicine');
  const withinDate=(v)=>{if(!v)return !from&&!to;const d=new Date(v);if(from&&d<new Date(from+'T00:00:00'))return false;if(to&&d>new Date(to+'T23:59:59'))return false;return true;};
  const byMedicine=(r)=>!medicineId||r.medicineId===medicineId;
  let title='', html='';
  const make=(rows,cols)=>`<table><thead><tr>${cols.map(c=>`<th>${esc(c[1])}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${cols.map(c=>`<td>${formatInventoryCell(c[0],r[c[0]])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  if(['stock','physical','usable','library','expiration','low','out'].includes(type)){
    let meds=inventoryMedicines().filter(byMedicine);
    if(type==='low')meds=meds.filter(m=>medicineStatus(m)==='Low Stock');
    if(type==='out')meds=meds.filter(m=>medicineStatus(m).includes('Out of Stock')||medicineStatus(m).includes('Only'));
    if(type==='expiration')meds=meds.filter(m=>['Expiring Soon','Expired Stock Only'].includes(medicineStatus(m)));
    const rows=meds.map(m=>{const st=medicineStock(m.medicineId);return {medicineId:m.medicineId,genericName:m.genericName,brandName:m.brandName,strength:m.strength,dosageForm:m.dosageForm,category:m.category,physical:st.physical,usable:st.usable,quarantined:st.quarantined,expired:st.expired,earliest:st.earliestExpiration,status:medicineStatus(m)};});
    title=type==='library'?'Medication Library Report':type==='physical'?'Physical Stock Report':type==='usable'?'Usable Stock Report':type==='expiration'?'Expiration Report':type==='low'?'Low-Stock Report':type==='out'?'Out-of-Stock Report':'Current Medicine Stock Report';
    html=make(rows,[['medicineId','ID'],['genericName','Medicine'],['brandName','Brand'],['strength','Strength'],['dosageForm','Form'],['category','Category'],['physical','Physical'],['usable','Usable'],['quarantined','Quarantined'],['expired','Expired'],['earliest','Earliest Expiry'],['status','Status']]);
  } else {
    const cfg={
      batches:['Active Batch Report','MedicineBatches','createdAt',[['batchId','Batch ID'],['medicineId','Medicine ID'],['batchNumber','Batch'],['supplier','Supplier'],['expirationDate','Expiration'],['physicalQuantity','Physical'],['quarantinedQuantity','Quarantined'],['status','Status']]],
      deliveries:['Delivery Report','MedicineDeliveries','deliveryDate',[['deliveryId','Delivery ID'],['medicineId','Medicine ID'],['supplier','Supplier'],['invoiceNumber','Invoice'],['batchNumber','Batch'],['deliveryDate','Date'],['quantityReceived','Quantity'],['totalCost','Total Cost'],['status','Status']]],
      dispensing:['Dispensing Report','MedicineDispensing','dispensingDate',[['dispensingId','Dispensing ID'],['patientName','Patient'],['medicineId','Medicine ID'],['batchNumber','Batch'],['quantityDispensed','Quantity'],['dispensedBy','Dispensed By'],['dispensingDate','Date'],['status','Status']]],
      counts:['Physical Count Session Report','PhysicalCountSessions','countDate',[['countSessionId','Session ID'],['countType','Type'],['scope','Scope'],['countDate','Date'],['leadAuditor','Lead Auditor'],['countedBy','Counted By'],['verifiedBy','Verified By'],['approvedBy','Approved By'],['status','Status']]],
      adjustments:['Adjustment Report','MedicineAdjustments','adjustmentDate',[['adjustmentId','Adjustment ID'],['medicineId','Medicine ID'],['batchNumber','Batch'],['systemQuantity','System Qty'],['physicalCount','Physical Qty'],['difference','Difference'],['adjustmentClassification','Classification'],['approvedBy','Approved By'],['status','Status']]],
      writeoffs:['Write-off Report','MedicineWriteOffs','discoveredDate',[['writeOffId','Write-off ID'],['medicineId','Medicine ID'],['batchNumber','Batch'],['quantity','Quantity'],['classification','Classification'],['justification','Justification'],['approvedBy','Approved By'],['disposalMethod','Disposal Method'],['status','Status']]],
      disposals:['Disposal Report','MedicineDisposals','disposalDate',[['disposalId','Disposal ID'],['writeOffId','Write-off ID'],['medicineId','Medicine ID'],['quantityDisposed','Quantity'],['disposalMethod','Method'],['disposalDate','Date'],['performedBy','Performed By'],['approvedBy','Approved By']]],
      quarantine:['Quarantine Report','MedicineQuarantine','quarantineDate',[['quarantineId','Quarantine ID'],['medicineId','Medicine ID'],['batchId','Batch ID'],['quantity','Quantity'],['reason','Reason'],['quarantineDate','Date'],['quarantinedBy','By'],['status','Status']]],
      ledger:['Complete Inventory Ledger','MedicineLedger','transactionDate',[['transactionDate','Date'],['transactionId','Transaction ID'],['transactionType','Type'],['medicineId','Medicine ID'],['batchId','Batch'],['patientId','Patient'],['quantityIn','In'],['quantityOut','Out'],['runningUsableBalance','Usable'],['runningPhysicalBalance','Physical'],['status','Status']]],
      audit:['Audit Trail Report','InventoryAuditLog','dateTime',[['dateTime','Date'],['user','User'],['action','Action'],['recordType','Record Type'],['recordId','Record ID'],['reason','Reason']]],
      reversals:['Reversal Report','TransactionReversals','reversalDate',[['reversalId','Reversal ID'],['originalTransactionId','Original Transaction'],['originalTransactionType','Type'],['reversalReason','Reason'],['requestedBy','Requested By'],['authorizedBy','Authorized By'],['reversalDate','Date'],['status','Status']]]
    }[type];
    if(!cfg)return;
    title=cfg[0]; const rows=invCollection(cfg[1]).filter(r=>withinDate(r[cfg[2]])&&byMedicine(r)); html=make(rows,cfg[3]);
  }
  closeModal(); printInventoryHtml(title,html); inventoryAudit('Report generated','Report',type,null,{from,to,medicineId},title);
}

function printMedicineLedger(medicineId) {
  const m=inventoryMedicines().find(x=>x.medicineId===medicineId); const rows=inventoryLedger().filter(x=>x.medicineId===medicineId).map(x=>`<tr><td>${esc(formatDateTime(x.transactionDate))}</td><td>${esc(x.transactionType)}</td><td>${esc(x.transactionId)}</td><td>${x.quantityIn}</td><td>${x.quantityOut}</td><td>${x.runningUsableBalance}</td><td>${x.runningPhysicalBalance}</td><td>${esc(x.status)}</td></tr>`).join(''); printInventoryHtml(`Medicine Ledger — ${m?m.genericName:medicineId}`,`<table><thead><tr><th>Date</th><th>Type</th><th>Transaction</th><th>In</th><th>Out</th><th>Usable</th><th>Physical</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>`);
}

function inventoryMoney(value) {
  return `₱${Number(value || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function deliveryPrintBody(rec) {
  const medicine = inventoryMedicines().find(m => m.medicineId === rec.medicineId) || {};
  const packages = Number(rec.packageQuantity || 0) || (Number(rec.unitsPerPackage || 0) > 0 ? Number(rec.quantityReceived || 0) / Number(rec.unitsPerPackage) : Number(rec.quantityReceived || 0));
  const unitsPerPackage = Number(rec.unitsPerPackage || medicine.unitsPerPackage || 1);
  const totalPieces = Number(rec.quantityReceived || (packages * unitsPerPackage));
  const unitCost = Number(rec.unitCost || 0);
  return `<div class="report-meta"><div><strong>Delivery ID:</strong> ${esc(rec.deliveryId)}</div><div><strong>Status:</strong> ${esc(deliveryStatusLabel(rec.status))}</div><div><strong>Delivery Date:</strong> ${esc(formatDate(rec.deliveryDate))}</div><div><strong>Invoice Number:</strong> ${esc(rec.invoiceNumber || '—')}</div></div>
  <table class="detail-table"><tbody>
    <tr><th>Medicine ID</th><td>${esc(rec.medicineId)}</td><th>Medicine</th><td>${esc([medicine.genericName, medicine.brandName, medicine.strength, medicine.dosageForm].filter(Boolean).join(' · '))}</td></tr>
    <tr><th>Supplier</th><td>${esc(rec.supplier || '—')}</td><th>Supplier Contact</th><td>${esc(rec.supplierContact || '—')}</td></tr>
    <tr><th>Purchase Order</th><td>${esc(rec.purchaseOrderNumber || '—')}</td><th>Batch / Lot Number</th><td>${esc(rec.batchNumber || '—')}</td></tr>
    <tr><th>Manufacturing Date</th><td>${esc(formatDate(rec.manufacturingDate))}</td><th>Expiration Date</th><td>${esc(formatDate(rec.expirationDate))}</td></tr>
    <tr><th>Quantity Received</th><td>${packages.toLocaleString()} package(s) / box(es)</td><th>Units per Package</th><td>${unitsPerPackage.toLocaleString()} piece(s)</td></tr>
    <tr><th>Total Pieces Received</th><td>${totalPieces.toLocaleString()}</td><th>Remaining Pieces</th><td>${Number(rec.remainingQuantity || 0).toLocaleString()}</td></tr>
    <tr><th>Unit Cost (Per Piece)</th><td>${inventoryMoney(unitCost)}</td><th>Total Cost</th><td>${inventoryMoney(rec.totalCost)}</td></tr>
    <tr><th>Storage Location</th><td>${esc(rec.storageLocation || '—')}</td><th>Reference Document</th><td>${esc(rec.reference || '—')}</td></tr>
    <tr><th>Remarks</th><td colspan="3" class="prewrap">${esc(rec.remarks || '—')}</td></tr>
  </tbody></table>
  <div class="signature-grid"><div><span>${esc(rec.receivedBy || '')}</span><strong>Received by</strong></div><div><span>${esc(rec.checkedBy || '')}</span><strong>Checked by</strong></div></div>`;
}


function deliveryStatusLabel(value) {
  if (value && typeof value === 'object') value = value.status;
  const text = String(value == null ? '' : value).trim();
  if (!text || text.startsWith('{') || text.startsWith('[') || text === '[object Object]') return 'Posted';
  const allowed = ['Draft','Posted','Reversed','Cancelled','Pending','Pending Approval','Approved','Rejected'];
  return allowed.includes(text) ? text : 'Posted';
}

function finiteInventoryNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function repairInventoryBalances() {
  const deliveries = invCollection('MedicineDeliveries');
  const dispensing = invCollection('MedicineDispensing');
  const adjustments = invCollection('MedicineAdjustments');
  const writeoffs = invCollection('MedicineWriteOffs');
  const batches = inventoryBatches();
  let changed = false;

  batches.forEach(batch => {
    const delivered = deliveries
      .filter(d => d.batchId === batch.batchId && deliveryStatusLabel(d.status) !== 'Reversed')
      .reduce((sum,d) => sum + finiteInventoryNumber(d.quantityReceived), 0);
    const dispensed = dispensing
      .filter(d => d.batchId === batch.batchId && String(d.status || 'Posted') === 'Posted')
      .reduce((sum,d) => sum + finiteInventoryNumber(d.quantityDispensed), 0);
    const adjusted = adjustments
      .filter(a => a.batchId === batch.batchId && String(a.status || 'Posted') === 'Posted')
      .reduce((sum,a) => sum + finiteInventoryNumber(a.difference), 0);
    const writtenOff = writeoffs
      .filter(w => w.batchId === batch.batchId && String(w.status || '') === 'Posted')
      .reduce((sum,w) => sum + finiteInventoryNumber(w.quantity), 0);

    const fallbackBase = finiteInventoryNumber(batch.quantityReceived, finiteInventoryNumber(batch.physicalQuantity));
    const base = delivered > 0 ? delivered : fallbackBase;
    const physical = Math.max(0, base + adjusted - dispensed - writtenOff);
    const quarantine = Math.min(physical, Math.max(0, finiteInventoryNumber(batch.quarantinedQuantity)));
    // Pending disposal is valid only when an actual non-posted write-off exists for this batch.
    const pending = writeoffs
      .filter(w => w.batchId === batch.batchId && ['Pending Verification','Pending Approval','Approved'].includes(String(w.status || '')))
      .reduce((sum,w) => sum + finiteInventoryNumber(w.quantity), 0);

    if (finiteInventoryNumber(batch.physicalQuantity) !== physical ||
        finiteInventoryNumber(batch.pendingDisposalQuantity) !== pending ||
        finiteInventoryNumber(batch.quarantinedQuantity) !== quarantine ||
        typeof batch.status === 'object' || String(batch.status || '').startsWith('{')) {
      batch.physicalQuantity = physical;
      batch.pendingDisposalQuantity = Math.min(physical, pending);
      batch.quarantinedQuantity = quarantine;
      batch.writtenOffQuantity = writtenOff;
      batch.status = physical <= 0 ? 'Depleted' : (quarantine >= physical && physical > 0 ? 'Quarantined' : 'Active');
      changed = true;
    }
  });

  deliveries.forEach(d => {
    const clean = deliveryStatusLabel(d.status);
    if (d.status !== clean) { d.status = clean; changed = true; }
    const b = batches.find(x => x.batchId === d.batchId);
    if (b) d.remainingQuantity = Math.max(0, finiteInventoryNumber(b.physicalQuantity));
  });

  if (changed) {
    saveInvCollection('MedicineBatches', batches);
    saveInvCollection('MedicineDeliveries', deliveries);
  }
}

function printDeliveryLedger(medicineId) {
  const medicine = inventoryMedicines().find(m => m.medicineId === medicineId) || {};
  const rows = invCollection('MedicineDeliveries').filter(r => r.medicineId === medicineId).sort((a,b) => String(b.deliveryDate || '').localeCompare(String(a.deliveryDate || '')));
  const bodyRows = rows.map(rec => {
    const unitsPerPackage = Number(rec.unitsPerPackage || medicine.unitsPerPackage || 1);
    const packages = Number(rec.packageQuantity || 0) || (unitsPerPackage > 0 ? Number(rec.quantityReceived || 0) / unitsPerPackage : 0);
    return `<tr><td>${esc(formatDate(rec.deliveryDate))}</td><td>${esc(rec.deliveryId)}</td><td>${esc(rec.invoiceNumber || '—')}</td><td>${esc(rec.supplier || '—')}</td><td>${esc(rec.batchNumber || '—')}</td><td>${esc(formatDate(rec.expirationDate))}</td><td class="num">${packages.toLocaleString()}</td><td class="num">${unitsPerPackage.toLocaleString()}</td><td class="num">${Number(rec.quantityReceived || 0).toLocaleString()}</td><td class="num">${inventoryMoney(rec.unitCost)}</td><td class="num">${inventoryMoney(rec.totalCost)}</td><td>${esc(deliveryStatusLabel(rec.status))}</td></tr>`;
  }).join('');
  printInventoryHtml(`Delivery Ledger — ${[medicine.genericName,medicine.strength,medicine.dosageForm].filter(Boolean).join(' ')}`, `<div class="report-meta"><div><strong>Medicine ID:</strong> ${esc(medicine.medicineId || medicineId)}</div><div><strong>Medicine:</strong> ${esc([medicine.genericName,medicine.brandName,medicine.strength,medicine.dosageForm].filter(Boolean).join(' · '))}</div><div><strong>Generated:</strong> ${esc(formatDateTime(new Date().toISOString()))}</div></div><table class="ledger-table"><thead><tr><th>Date</th><th>Delivery ID</th><th>Invoice</th><th>Supplier</th><th>Batch</th><th>Expiration</th><th>Packages</th><th>Pieces / Package</th><th>Total Pieces</th><th>Cost / Piece</th><th>Total Cost</th><th>Status</th></tr></thead><tbody>${bodyRows || '<tr><td colspan="12">No delivery records found.</td></tr>'}</tbody></table>`, true);
}

function printInventoryTransaction(type,id) {
  const cfg={delivery:['MedicineDeliveries','deliveryId'],adjustment:['MedicineAdjustments','adjustmentId'],writeoff:['MedicineWriteOffs','writeOffId']}[type];
  if(!cfg)return;
  const rec=invCollection(cfg[0]).find(r=>r[cfg[1]]===id);
  if(!rec)return;
  if(type==='delivery') return printInventoryHtml('Medicine Delivery Report', deliveryPrintBody(rec));
  printInventoryHtml(`${type.charAt(0).toUpperCase()+type.slice(1)} Report`,`<pre>${esc(JSON.stringify(rec,null,2))}</pre>`);
}

function printInventoryHtml(title,body,landscape=false) {
  const w=window.open('','_blank','width=1100,height=900'); if(!w)return invToast('Allow pop-ups to print the report.','error');
  const settings=getSettings();
  w.document.write(`<!doctype html><html><head><title>${esc(title)}</title><style>
  @page{size:letter ${landscape?'landscape':'portrait'};margin:.35in}
  *{box-sizing:border-box}body{font-family:Arial,sans-serif;font-size:9.5pt;color:#111;margin:0}.doctor{text-align:center;border-bottom:2px solid #111;padding:0 0 7px;margin:0 0 8px}.doctor h1{font-size:14.5pt;margin:0;font-weight:800;white-space:nowrap}.doctor p{font-size:8pt;margin:1px 0}.report-title{text-align:center;font-size:12pt;font-weight:700;text-transform:uppercase;margin:8px 0 10px}.report-meta{display:grid;grid-template-columns:repeat(3,1fr);gap:5px 12px;margin:0 0 10px;font-size:8.5pt}.detail-table,.ledger-table{width:100%;border-collapse:collapse}.detail-table th,.detail-table td,.ledger-table th,.ledger-table td{border:1px solid #555;padding:5px;vertical-align:top}.detail-table th{background:#f2f2f2}.physical-count-print-table{table-layout:fixed}.physical-count-print-table col.pc-col-no{width:0.65in}.physical-count-print-table col.pc-col-medicine{width:auto}.physical-count-print-table col.pc-col-units{width:1.02in}.physical-count-print-table col.pc-col-boxes{width:0.78in}.physical-count-print-table col.pc-col-pieces{width:0.85in}.physical-count-print-table col.pc-col-total{width:1.00in}.physical-count-print-table col.pc-col-system{width:0.88in}.physical-count-print-table col.pc-col-variance{width:0.78in}.physical-count-print-table th,.physical-count-print-table td{padding:5px 4px;line-height:1.12}.physical-count-print-table th{white-space:nowrap;text-align:center}.physical-count-print-table td.num{text-align:right}.physical-count-print-table td.pc-medicine{font-size:9pt;overflow-wrap:anywhere}.ledger-table{font-size:7pt}.ledger-table th{background:#f2f2f2;white-space:nowrap}.num{text-align:right;white-space:nowrap}.prewrap{white-space:pre-wrap}.signature-grid{display:grid;grid-template-columns:1fr 1fr;gap:70px;margin-top:40px;text-align:center}.signature-grid div{border-top:1px solid #111;padding-top:4px}.signature-grid span{display:block;min-height:16px;font-weight:700}.signature-grid strong{display:block;font-size:8pt;font-weight:400}pre{white-space:pre-wrap;border:1px solid #777;padding:8px;font-size:8pt}@media print{button{display:none}}
  </style></head><body><div class="doctor"><h1>${esc(settings.doctorName || 'RUPHIL MAY A. DUEÑAS, MD, FPOGS')}</h1><p>Fellow, Philippine Obstetrical and Gynecological Society</p><p>Prenatal Check up, Gyne Check up, Vaccination, Papsmear</p></div><div class="report-title">${esc(title)}</div>${body}<script>window.onload=()=>setTimeout(()=>window.print(),500)<\/script></body></html>`); w.document.close();
}

function invModal(title,body,footer) { document.getElementById('modalMount').innerHTML=`<div class="modal-backdrop"><div class="modal inventory-modal"><div class="modal-head"><h2>${esc(title)}</h2><button class="btn" onclick="closeModal()">×</button></div><div class="modal-body">${body}</div><div class="modal-foot">${footer}</div></div></div>`; }
function invInput(label,id,value='',type='text',readonly=false){return `<div class="field"><label>${esc(label)}</label><input id="${id}" type="${type}" value="${attr(value||'')}" ${readonly?'readonly':''}></div>`;}
function invTextarea(label,id,value=''){return `<div class="field"><label>${esc(label)}</label><textarea id="${id}">${esc(value||'')}</textarea></div>`;}
function invSelect(label,id,value,options){return `<div class="field"><label>${esc(label)}</label><select id="${id}">${options.map(o=>{const v=typeof o==='object'?o.value:o,l=typeof o==='object'?o.label:o;return `<option value="${attr(v)}" ${String(v)===String(value)?'selected':''}>${esc(l)}</option>`}).join('')}</select></div>`;}
function invVal(id){const el=document.getElementById(id);return el?el.value:'';}
function invToast(message,type='info'){let host=document.getElementById('toastHost');if(!host){host=document.createElement('div');host.id='toastHost';host.className='toast-host';document.body.appendChild(host);}const t=document.createElement('div');t.className=`toast ${type}`;t.textContent=message;host.appendChild(t);setTimeout(()=>t.remove(),3500);}
function autoUploadInventory(){ /* addToSyncQueue starts the quiet upload automatically. */ }

function markInventoryPayloadSynced(payload) {
  if (!payload || payload.type !== 'inventory_record' || !payload.data) return;
  const { collection, record } = payload.data; const key=INV_COLLECTION_KEY[collection]; if(!key||!record)return; const rows=invRead(key,[]); const idField=Object.keys(record).find(k=>/Id$/.test(k)||k==='medicineId'||k==='batchId'||k==='ledgerId'||k==='auditLogId'); if(!idField)return; const i=rows.findIndex(x=>x[idField]===record[idField]); if(i>=0){rows[i].syncStatus='synced';rows[i].syncedAt=new Date().toISOString();invWrite(key,rows);}
}

function mergeInventoryCloudPayload(payload) {
  if (!payload || !payload.inventory) return;
  Object.entries(payload.inventory).forEach(([collection,cloudRows])=>{
    const key=INV_COLLECTION_KEY[collection]; if(!key||!Array.isArray(cloudRows))return; const local=invRead(key,[]); const map=new Map(); const identify=o=>Object.entries(o||{}).find(([k,v])=>(/Id$/.test(k)||['medicineId','batchId','ledgerId','auditLogId'].includes(k))&&v)?.[1]; local.forEach(r=>{const id=identify(r);if(id)map.set(id,r)}); cloudRows.forEach(r=>{const id=identify(r);if(!id)return;const existing=map.get(id);if(existing&&existing.syncStatus==='pending')return;map.set(id,Object.assign({},r,{syncStatus:'synced'}));}); invWrite(key,Array.from(map.values()));
  });
  initializeMedicineInventory();
  repairInventoryBalances();
}

function inventoryBackupData(){const out={};Object.entries(INV_COLLECTION_KEY).forEach(([name,key])=>out[name]=invRead(key,[]));out.settings=inventorySettings();return out;}
function importInventoryBackup(data){if(!data)return;Object.entries(INV_COLLECTION_KEY).forEach(([name,key])=>{if(Array.isArray(data[name]))invWrite(key,data[name]);});if(data.settings)invWrite(INV_KEYS.settings,data.settings);}

initializeMedicineInventory();
repairInventoryBalances();

/* Dedicated Physical Count main module — secretary-friendly medicine count by boxes and pieces. */
let physicalCountRows = [];
let physicalCountSessionMeta = null;

function buildDedicatedPhysicalCountRows() {
  return inventoryMedicines().filter(m => m.status === 'Active').map(m => {
    const stock = medicineStock(m.medicineId);
    const units = Math.max(1, Number(m.unitsPerPackage || 1));
    return {
      medicineId: m.medicineId,
      medicineName: [m.genericName, m.brandName ? `(${m.brandName})` : '', m.strength].filter(Boolean).join(' '),
      packageLabel: m.packagingType || 'Box / Package',
      unitsPerPackage: units,
      systemPieces: Number(stock.physical || 0),
      boxes: '',
      pieces: '',
      totalPieces: '',
      variance: ''
    };
  });
}

function physicalCountTotal(row) {
  const boxes = row.boxes === '' ? 0 : Number(row.boxes || 0);
  const pieces = row.pieces === '' ? 0 : Number(row.pieces || 0);
  if (!Number.isFinite(boxes) || !Number.isFinite(pieces) || boxes < 0 || pieces < 0) return '';
  return (boxes * Number(row.unitsPerPackage || 1)) + pieces;
}

function refreshPhysicalCountDerived(index) {
  const row = physicalCountRows[index];
  if (!row) return;
  row.totalPieces = physicalCountTotal(row);
  row.variance = row.totalPieces === '' ? '' : Number(row.totalPieces) - Number(row.systemPieces || 0);
  const total = document.getElementById(`pc_total_${index}`);
  const variance = document.getElementById(`pc_var_${index}`);
  if (total) total.textContent = row.totalPieces === '' ? '—' : Number(row.totalPieces).toLocaleString();
  if (variance) {
    variance.textContent = row.variance === '' ? '—' : (Number(row.variance) > 0 ? `+${row.variance}` : String(row.variance));
    variance.className = `physical-count-variance ${Number(row.variance||0) > 0 ? 'positive' : Number(row.variance||0) < 0 ? 'negative' : 'matched'}`;
  }
}

function renderPhysicalCountRowsTable() {
  if (!physicalCountRows.length) return '<div class="empty-state">No active medicines are available for physical count.</div>';
  return `<div class="physical-count-table-wrap"><table class="data-table physical-count-table"><thead><tr>
    <th>No.</th><th>Medicine</th><th>Units / Box</th><th>Boxes</th><th>Pieces</th><th>Total Pieces</th><th>System Stock</th><th>Variance</th>
  </tr></thead><tbody>${physicalCountRows.map((r,i)=>`<tr>
    <td class="pc-no">${i+1}</td>
    <td><b>${esc(r.medicineName)}</b><small>${esc(r.packageLabel)} · ${esc(r.medicineId)}</small></td>
    <td class="num"><input class="physical-count-units-input" type="number" min="1" step="1" inputmode="numeric" value="${attr(r.unitsPerPackage)}" aria-label="Units per box for ${attr(r.medicineName)}" onchange="updatePhysicalCountUnits(${i}, this.value)" oninput="updatePhysicalCountUnits(${i}, this.value, false)"></td>
    <td><input class="physical-count-input" type="number" min="0" step="1" inputmode="numeric" value="${attr(r.boxes)}" aria-label="Boxes for ${attr(r.medicineName)}" oninput="physicalCountRows[${i}].boxes=this.value;refreshPhysicalCountDerived(${i})"></td>
    <td><input class="physical-count-input" type="number" min="0" step="1" inputmode="numeric" value="${attr(r.pieces)}" aria-label="Pieces for ${attr(r.medicineName)}" oninput="physicalCountRows[${i}].pieces=this.value;refreshPhysicalCountDerived(${i})"></td>
    <td class="num"><b id="pc_total_${i}">${r.totalPieces === '' ? '—' : Number(r.totalPieces).toLocaleString()}</b></td>
    <td class="num">${Number(r.systemPieces).toLocaleString()}</td>
    <td class="num"><span id="pc_var_${i}" class="physical-count-variance ${Number(r.variance||0)>0?'positive':Number(r.variance||0)<0?'negative':'matched'}">${r.variance === '' ? '—' : (Number(r.variance)>0?`+${r.variance}`:String(r.variance))}</span></td>
  </tr>`).join('')}</tbody></table></div>`;
}

function updatePhysicalCountUnits(index, value, rerender = true) {
  const row = physicalCountRows[index];
  if (!row) return;
  const units = Math.max(1, Number(value || 1));
  if (!Number.isFinite(units)) return;
  row.unitsPerPackage = Math.trunc(units);
  row.totalPieces = physicalCountTotal(row);
  row.variance = row.totalPieces === '' ? '' : Number(row.totalPieces) - Number(row.systemPieces || 0);
  if (rerender) {
    render();
  } else {
    refreshPhysicalCountDerived(index);
  }
}

function savePhysicalCountUnitsToInventory() {
  const rows = inventoryMedicines();
  let changed = 0;
  physicalCountRows.forEach(r => {
    const idx = rows.findIndex(m => m.medicineId === r.medicineId);
    if (idx < 0) return;
    const units = Math.max(1, Math.trunc(Number(r.unitsPerPackage || 1)));
    if (Number(rows[idx].unitsPerPackage || 1) !== units) {
      const prev = Object.assign({}, rows[idx]);
      rows[idx] = Object.assign({}, rows[idx], { unitsPerPackage: units, updatedAt: new Date().toISOString(), updatedBy: (getCurrentUser() || {}).fullName || (getCurrentUser() || {}).username || 'Clinic User', syncStatus: 'pending' });
      queueInventoryRecord('MedicationLibrary', rows[idx]);
      inventoryAudit('Medicine Units / Box updated from Physical Count', 'MedicationLibrary', rows[idx].medicineId, prev, rows[idx]);
      changed++;
    }
  });
  if (!changed) return invToast('No Units / Box changes to save.', 'success');
  saveInvCollection('MedicationLibrary', rows);
  physicalCountRows = buildDedicatedPhysicalCountRows().map((row, i) => {
    const old = physicalCountRows[i];
    return Object.assign(row, { boxes: old?.boxes ?? '', pieces: old?.pieces ?? '', totalPieces: old?.totalPieces ?? '', variance: old?.variance ?? '' });
  });
  render();
  invToast(`${changed} medicine record${changed === 1 ? '' : 's'} updated in Medicine Inventory.`, 'success');
  autoUploadInventory();
}

function resetDedicatedPhysicalCount() {
  physicalCountRows = buildDedicatedPhysicalCountRows();
  physicalCountSessionMeta = null;
  render();
}

function renderPhysicalCountScreen() {
  if (!physicalCountRows.length) physicalCountRows = buildDedicatedPhysicalCountRows();
  const sessionId = physicalCountSessionMeta ? physicalCountSessionMeta.sessionId : invNextId('PCS', invCollection('PhysicalCountSessions'), 'countSessionId');
  const currentUser = getCurrentUser() || {};
  const doctor = getSettings().doctorName || '';
  const countedBy = physicalCountSessionMeta?.countedBy || currentUser.fullName || currentUser.username || '';
  const countDate = physicalCountSessionMeta?.countDate || new Date().toISOString().slice(0,10);
  const type = physicalCountSessionMeta?.countType || 'Periodic Physical Count';
  const checkedBy = physicalCountSessionMeta?.checkedBy || doctor;
  const approvedBy = physicalCountSessionMeta?.approvedBy || doctor;
  return `<div class="physical-count-page">
    <div class="physical-count-toolbar"><div><h2>Physical Count</h2><p>Secretary records the actual medicine stock by <b>boxes</b> and <b>pieces</b>. Total Pieces = Boxes × Units per Box + Pieces.</p></div><div class="inventory-actions"><button class="btn" onclick="resetDedicatedPhysicalCount()">New Count</button><button class="btn" onclick="savePhysicalCountUnitsToInventory()">Save Units / Box</button><button class="btn" onclick="printDedicatedPhysicalCountPreview()">Print Count Sheet</button></div></div>
    <div class="physical-count-meta-grid">
      ${invInput('Count Session ID','pc_sessionId',sessionId,'text',true)}
      ${invSelect('Count Type','pc_countType',type,['Opening / Starting Inventory','Periodic Physical Count','Reconciliation Count'])}
      ${invInput('Count Date','pc_countDate',countDate,'date')}
      ${invInput('Counted By (Secretary)','pc_countedBy',countedBy)}
      ${invInput('Checked By (Doctor)','pc_checkedBy',checkedBy)}
      ${invInput('Approved By (Doctor)','pc_approvedBy',approvedBy)}
      ${invInput('Reference No.','pc_reference',physicalCountSessionMeta?.referenceCode || '')}
      ${invInput('Storage / Area','pc_storage','Clinic Medicine Cabinet')}
    </div>
    <div id="physicalCountTableMount">${renderPhysicalCountRowsTable()}</div>
    <div class="physical-count-footer"><button class="btn btn-primary" onclick="saveDedicatedPhysicalCount()">Save Physical Count</button></div>
    ${renderPhysicalCountHistory()}
  </div>`;
}

function collectDedicatedPhysicalCountRows() {
  physicalCountRows.forEach(r => { r.totalPieces = physicalCountTotal(r); r.variance = r.totalPieces === '' ? '' : Number(r.totalPieces) - Number(r.systemPieces || 0); });
}

function saveDedicatedPhysicalCount() {
  collectDedicatedPhysicalCountRows();
  const incomplete=physicalCountRows.find(r=>r.totalPieces==='');
  if(incomplete)return invToast(`Enter Boxes and/or Pieces for ${incomplete.medicineName}. Use 0 when none are present.`,'error');

  const date=invVal('pc_countDate')||new Date().toISOString().slice(0,10);
  const countType=invVal('pc_countType')||'Periodic Physical Count';
  const countedBy=invVal('pc_countedBy').trim();
  const checkedBy=invVal('pc_checkedBy').trim();
  const approvedBy=invVal('pc_approvedBy').trim();
  if(!countedBy)return invToast('Counted By is required.','error');
  if(!checkedBy||!approvedBy)return invToast('Checked By and Approved By must be the doctor reviewer.','error');

  const now=new Date().toISOString();
  const sessionId=invVal('pc_sessionId');
  const sessions=invCollection('PhysicalCountSessions');
  const items=invCollection('PhysicalCountItems');
  const existingIndex=sessions.findIndex(x=>x.countSessionId===sessionId);
  const existing=existingIndex>=0?sessions[existingIndex]:null;
  if(existing && !/pending|recorded/i.test(String(existing.status||''))) return invToast('This physical count has already been reconciled/posted and cannot be edited.','warning');

  const session={
    countSessionId:sessionId,
    countTitle:`${countType} - Medicine Count`,
    countType,
    scope:'Full Medication Library',
    countDate:date,
    startTime:existing?.startTime||now,
    endTime:now,
    storageLocation:invVal('pc_storage')||'Clinic Medicine Cabinet',
    leadAuditor:checkedBy,
    countedBy,
    verifiedBy:checkedBy,
    approvedBy,
    referenceCode:invVal('pc_reference').trim(),
    blindCountEnabled:false,
    status:'Recorded - Pending Reconciliation',
    notes:'Dedicated box-and-piece physical count. Variances require doctor review before any stock adjustment.',
    createdAt:existing?.createdAt||now,
    createdBy:existing?.createdBy||countedBy,
    updatedAt:now,
    updatedBy:(getCurrentUser()||{}).fullName||(getCurrentUser()||{}).username||countedBy,
    syncStatus:'pending'
  };
  if(existingIndex>=0){
    sessions[existingIndex]=Object.assign({},existing,session);
  }else{
    sessions.unshift(session);
  }
  queueInventoryRecord('PhysicalCountSessions',sessions[existingIndex>=0?existingIndex:0],'save');

  const existingByMedicine=new Map(items.filter(i=>i.countSessionId===sessionId).map(i=>[i.medicineId,i]));
  const incoming=new Set();
  const updatedItems=items.slice();

  physicalCountRows.forEach(r=>{
    incoming.add(r.medicineId);
    const prev=existingByMedicine.get(r.medicineId);
    const item=Object.assign({},prev||{},{
      countItemId:prev?.countItemId||createId('PCI'),
      countSessionId:sessionId,
      medicineId:r.medicineId,
      batchId:prev?.batchId||'',
      systemQuantity:Number(r.systemPieces||0),
      firstPhysicalCount:Number(r.totalPieces),
      recountQuantity:prev?.recountQuantity||'',
      finalAcceptedCount:Number(r.totalPieces),
      difference:Number(r.variance||0),
      classification:countType.indexOf('Opening')===0?'Opening Inventory':Number(r.variance||0)>0?'Excess Found':Number(r.variance||0)<0?'Shortage Found':'Matched',
      recountRequired:Number(r.variance||0)!==0,
      verificationStatus:'Pending Doctor Review',
      boxesCounted:Number(r.boxes||0),
      loosePiecesCounted:Number(r.pieces||0),
      unitsPerPackage:Number(r.unitsPerPackage||1),
      notes:prev?.notes||'',
      recordJSON:JSON.stringify({medicineName:r.medicineName,packageLabel:r.packageLabel}),
      syncedAt:'',
      updatedAt:now,
      syncStatus:'pending'
    });
    const idx=updatedItems.findIndex(i=>i.countItemId===item.countItemId);
    if(idx>=0)updatedItems[idx]=item;else updatedItems.unshift(item);
    queueInventoryRecord('PhysicalCountItems',item,'save');
  });

  updatedItems.filter(i=>i.countSessionId===sessionId&&!incoming.has(i.medicineId)).forEach(i=>queueInventoryRecord('PhysicalCountItems',i,'delete'));
  const finalItems=updatedItems.filter(i=>!(i.countSessionId===sessionId&&!incoming.has(i.medicineId)));

  saveInvCollection('PhysicalCountSessions',sessions);
  saveInvCollection('PhysicalCountItems',finalItems);

  physicalCountSessionMeta={
    sessionId,countedBy,checkedBy,approvedBy,countDate:date,countType,
    referenceCode:session.referenceCode,storageLocation:session.storageLocation,editing:false
  };
  render();
  invToast(existing ? 'Physical count updated successfully. It remains pending doctor reconciliation.' : 'Physical count saved. No inventory stock was changed.','success');
}

function renderPhysicalCountHistory() {
  const sessions = invCollection('PhysicalCountSessions').slice().sort((a,b)=>String(b.countDate||b.createdAt||'').localeCompare(String(a.countDate||a.createdAt||''))).slice(0,12);
  if (!sessions.length) return '<div class="physical-count-history"><h3>Physical Count History</h3><div class="empty-state">No physical count sessions recorded yet.</div></div>';
  return `<div class="physical-count-history"><div class="section-head"><h3>Physical Count History</h3></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Session</th><th>Type</th><th>Counted By</th><th>Approved By</th><th>Status</th><th>Action</th></tr></thead><tbody>${sessions.map(s=>{
    const pending = String(s.status||'').toLowerCase().includes('pending') || String(s.status||'').toLowerCase().includes('recorded');
    return `<tr><td>${esc(formatDate(s.countDate))}</td><td>${esc(s.countSessionId)}</td><td>${esc(s.countType)}</td><td>${esc(s.countedBy||'')}</td><td>${esc(s.approvedBy||'')}</td><td>${esc(s.status||'')}</td><td>
      <button class="btn btn-small" onclick="printDedicatedPhysicalCountSession('${attr(s.countSessionId)}')">Print</button>
      ${pending ? ` <button class="btn btn-small" onclick="editPhysicalCountSession('${attr(s.countSessionId)}')">Edit</button>
      <button class="btn btn-small btn-danger" onclick="deletePhysicalCountSession('${attr(s.countSessionId)}')">Delete</button>
      <button class="btn btn-small btn-primary" onclick="openPhysicalCountReview('${attr(s.countSessionId)}')">Review &amp; Reconcile</button>` : ''}
    </td></tr>`;
  }).join('')}</tbody></table></div></div>`;
}


function editPhysicalCountSession(sessionId) {
  const session=invCollection('PhysicalCountSessions').find(s=>s.countSessionId===sessionId);
  if(!session)return invToast('Physical count session was not found.','error');
  const status=String(session.status||'').toLowerCase();
  if(!status.includes('pending')&&!status.includes('recorded')) return invToast('Only a pending physical count can be edited.','warning');

  const items=invCollection('PhysicalCountItems').filter(i=>i.countSessionId===sessionId);
  const byMedicine=new Map(items.map(i=>[i.medicineId,i]));
  physicalCountRows=buildDedicatedPhysicalCountRows().map(row=>{
    const item=byMedicine.get(row.medicineId);
    if(!item)return row;
    return Object.assign(row,{
      boxes:Number(item.boxesCounted||0),
      pieces:Number(item.loosePiecesCounted||0),
      totalPieces:Number(item.finalAcceptedCount||0),
      variance:Number(item.difference||0),
      unitsPerPackage:Number(item.unitsPerPackage||row.unitsPerPackage||1)
    });
  });
  physicalCountSessionMeta={
    sessionId:session.countSessionId,
    countedBy:session.countedBy||'',
    checkedBy:session.verifiedBy||session.leadAuditor||'',
    approvedBy:session.approvedBy||'',
    countDate:session.countDate||new Date().toISOString().slice(0,10),
    countType:session.countType||'Periodic Physical Count',
    referenceCode:session.referenceCode||'',
    storageLocation:session.storageLocation||'Clinic Medicine Cabinet',
    editing:true
  };
  render();
  setTimeout(()=>document.getElementById('physicalCountTableMount')?.scrollIntoView({behavior:'smooth',block:'start'}),0);
  invToast(`Editing ${sessionId}. Save Physical Count to update this same record.`,'success');
}

function deletePhysicalCountSession(sessionId) {
  const sessions=invCollection('PhysicalCountSessions');
  const session=sessions.find(s=>s.countSessionId===sessionId);
  if(!session)return invToast('Physical count session was not found.','error');
  const status=String(session.status||'').toLowerCase();
  if(!status.includes('pending')&&!status.includes('recorded')) return invToast('A posted/reconciled physical count cannot be deleted from history.','warning');

  if(!window.confirm(`Delete Physical Count ${sessionId}?\\n\\nThis removes the saved count and its count rows. Medicine Inventory stock will not be changed because this count has not been posted.`)) return;

  const items=invCollection('PhysicalCountItems').filter(i=>i.countSessionId===sessionId);
  const remainingItems=invCollection('PhysicalCountItems').filter(i=>i.countSessionId!==sessionId);
  const remainingSessions=sessions.filter(s=>s.countSessionId!==sessionId);

  items.forEach(i=>queueInventoryRecord('PhysicalCountItems',i,'delete'));
  queueInventoryRecord('PhysicalCountSessions',session,'delete');
  saveInvCollection('PhysicalCountItems',remainingItems);
  saveInvCollection('PhysicalCountSessions',remainingSessions);
  inventoryAudit('Physical count deleted before reconciliation','PhysicalCountSessions',sessionId,session,null,'Pending physical count deleted before inventory posting.');

  if(physicalCountSessionMeta?.sessionId===sessionId){
    physicalCountSessionMeta=null;
    physicalCountRows=buildDedicatedPhysicalCountRows();
  }
  render();
  invToast(`Physical count ${sessionId} deleted. Inventory stock was not changed.`,'success');
}

function physicalCountPrintRows(sessionId) {
  const session = invCollection('PhysicalCountSessions').find(s=>s.countSessionId===sessionId);
  if (!session) return null;
  const items = physicalCountCanonicalItems(sessionId);
  return { session, items };
}


function openPhysicalCountReview(sessionId) {
  const session=invCollection('PhysicalCountSessions').find(s=>s.countSessionId===sessionId);
  if(!session)return invToast('Physical count session was not found.','error');
  if(!String(session.status||'').toLowerCase().includes('pending'))return invToast('This physical count is already reconciled or posted.','warning');
  const items=physicalCountCanonicalItems(sessionId);
  const rows=items.map((i,n)=>{let meta={};try{meta=JSON.parse(i.recordJSON||'{}')}catch(e){} const d=Number(i.difference||0);return `<tr><td>${n+1}</td><td>${esc(meta.medicineName||i.medicineId)}</td><td>${Number(i.systemQuantity||0)}</td><td>${Number(i.finalAcceptedCount||0)}</td><td class="${d>0?'positive':d<0?'negative':'matched'}">${d>0?'+':''}${d}</td><td>${esc(i.classification||'')}</td></tr>`}).join('');
  const body=`<div class="report-meta"><div><b>Session:</b> ${esc(session.countSessionId)}</div><div><b>Count Date:</b> ${esc(formatDate(session.countDate))}</div><div><b>Counted By:</b> ${esc(session.countedBy||'')}</div><div><b>Doctor:</b> ${esc(getSettings().doctorName||session.approvedBy||'')}</div></div><div class="reconciliation-review-note">The Doctor must review the physical count before inventory is changed. Posting will update Medicine Inventory and create an audit/ledger trail.</div><table class="detail-table"><thead><tr><th>#</th><th>Medicine</th><th>System</th><th>Physical</th><th>Variance</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table>${invTextarea('Doctor Reconciliation Remarks','pcr_doctorRemarks','')}`;
  invModal('Review & Reconcile Physical Count',body,`<button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="approveAndPostPhysicalCount('${attr(sessionId)}')">Approve &amp; Post to Inventory</button>`);
}
function approveAndPostPhysicalCount(sessionId) {
  const sessions=invCollection('PhysicalCountSessions'); const si=sessions.findIndex(s=>s.countSessionId===sessionId); if(si<0)return invToast('Physical count session was not found.','error');
  const session=sessions[si]; if(!String(session.status||'').toLowerCase().includes('pending'))return invToast('This physical count is already reconciled or posted.','warning');
  const doctor=getSettings().doctorName||''; const items=physicalCountCanonicalItems(sessionId); if(!items.length)return invToast('There are no count rows to reconcile.','error');
  const remarks=invVal('pcr_doctorRemarks').trim(); const batches=inventoryBatches(); const adjustments=invCollection('MedicineAdjustments'); const ledger=inventoryLedger(); const now=new Date().toISOString();
  const byMedicine=new Map(); items.forEach(i=>{if(!byMedicine.has(i.medicineId))byMedicine.set(i.medicineId,[]);byMedicine.get(i.medicineId).push(i);});
  let posted=0;
  for(const [medicineId, rows] of byMedicine.entries()){
    const target=rows.reduce((s,i)=>s+Number(i.finalAcceptedCount||0),0); const current=rows.reduce((s,i)=>s+Number(i.systemQuantity||0),0); const delta=target-current; const opening=String(session.countType||'').toLowerCase().includes('opening');
    let medBatches=batches.filter(b=>b.medicineId===medicineId&&b.status!=='Reversed');
    if(delta>0){
      const b=medBatches.slice().sort((a,b)=>String(a.expirationDate||'9999').localeCompare(String(b.expirationDate||'9999')))[0];
      if(b){b.physicalQuantity=Number(b.physicalQuantity||0)+delta;b.usableQuantity=Number(b.usableQuantity||0)+delta;b.updatedAt=now;b.syncStatus='pending';queueInventoryRecord('MedicineBatches',b);}
      else {const r=rows[0];const batch={batchId:createId('BAT'),medicineId,batchNumber:`OPEN-${session.countDate.replaceAll('-','')}`,supplier:'',invoiceNumber:'',purchaseOrderNumber:'',deliveryDate:session.countDate,manufacturingDate:'',expirationDate:'',packageQuantity:target,unitsPerPackage:Number(r.unitsPerPackage||1),quantityReceived:target,physicalQuantity:target,usableQuantity:target,quarantinedQuantity:0,pendingDisposalQuantity:0,writtenOffQuantity:0,unitCost:0,totalCost:0,storageLocation:session.storageLocation||inventorySettings().defaultStorageLocation,status:'Active',createdAt:now,createdBy:session.countedBy||doctor,updatedAt:now,syncStatus:'pending'};batches.push(batch);medBatches=[batch];queueInventoryRecord('MedicineBatches',batch);}
    } else if(delta<0){
      let remaining=Math.abs(delta);
      for(const b of medBatches.slice().sort((a,b)=>String(a.expirationDate||'9999').localeCompare(String(b.expirationDate||'9999')))){
        const take=Math.min(remaining,Math.max(0,Number(b.physicalQuantity||0))); if(take<=0)continue;
        b.physicalQuantity=Number(b.physicalQuantity||0)-take;b.usableQuantity=Math.max(0,Number(b.usableQuantity||0)-take);b.updatedAt=now;b.syncStatus='pending';queueInventoryRecord('MedicineBatches',b);remaining-=take;if(remaining<=0)break;
      }
      if(remaining>0)return invToast(`Cannot post shortage for ${medicineId}; inventory batches do not contain enough stock.`,'error');
    }
    const adj={adjustmentId:invNextId('ADJ',adjustments,'adjustmentId'),countSessionId:sessionId,medicineId,batchId:medBatches[0]?.batchId||'',batchNumber:medBatches[0]?.batchNumber||'',systemQuantity:current,physicalCount:target,difference:delta,adjustmentDirection:delta>0?'Positive':delta<0?'Negative':'Matched',adjustmentQuantity:Math.abs(delta),adjustmentClassification:opening?'Opening Inventory':'Physical Count Reconciliation',auditorName:doctor,verifiedBy:session.verifiedBy||doctor,approvedBy:doctor,auditReferenceCode:session.referenceCode||'',justification:remarks||(opening?'Doctor-approved opening inventory.':'Doctor-approved physical count reconciliation.'),adjustmentDate:now,status:'Posted',createdAt:now,createdBy:session.countedBy||doctor,syncStatus:'pending'};
    adjustments.unshift(adj);queueInventoryRecord('MedicineAdjustments',adj);
    if(delta!==0){const line={transactionId:adj.adjustmentId,transactionType:opening?'Opening Balance':'Physical Count Reconciliation',medicineId,batchId:adj.batchId,quantityIn:delta>0?delta:0,quantityOut:delta<0?Math.abs(delta):0,usableStockEffect:delta,physicalStockEffect:delta,auditor:doctor,reason:adj.justification,status:'Posted',transactionDate:now,responsibleUser:doctor};ledger.unshift(line);queueInventoryRecord('MedicineLedger',line);}
    rows.forEach(i=>{i.verificationStatus='Reconciled';i.reconciledAt=now;i.reconciledBy=doctor;i.reconciliationRemarks=remarks;i.syncStatus='pending';queueInventoryRecord('PhysicalCountItems',i);}); posted++;
  }
  session.status='Reconciled - Posted to Inventory';session.reconciledAt=now;session.reconciledBy=doctor;session.approvedBy=doctor;session.doctorRemarks=remarks;session.syncStatus='pending';sessions[si]=session;
  saveInvCollection('MedicineBatches',batches);saveInvCollection('MedicineAdjustments',adjustments);saveInvCollection('MedicineLedger',ledger);saveInvCollection('PhysicalCountItems',invCollection('PhysicalCountItems'));saveInvCollection('PhysicalCountSessions',sessions);queueInventoryRecord('PhysicalCountSessions',session);
  inventoryAudit('Physical count approved and posted to inventory','PhysicalCountSessions',sessionId,{status:'Recorded - Pending Reconciliation'},{status:session.status,approvedBy:doctor},remarks);
  closeModal();render();invToast(`${posted} medicine balance(s) reconciled and posted to Medicine Inventory.`,'success');autoUploadInventory();
}

function printDedicatedPhysicalCountSession(sessionId) {
  const data = physicalCountPrintRows(sessionId); if (!data) return invToast('Physical count session was not found.','error');
  const rows = data.items.map((i,n)=>{ let meta={}; try{meta=JSON.parse(i.recordJSON||'{}')}catch(e){} return `<tr><td>${n+1}</td><td class="pc-medicine">${esc(meta.medicineName||i.medicineId)}</td><td class="num">${Number(i.unitsPerPackage||1)}</td><td class="num">${Number(i.boxesCounted||0)}</td><td class="num">${Number(i.loosePiecesCounted||0)}</td><td class="num"><b>${Number(i.finalAcceptedCount||0)}</b></td><td class="num">${Number(i.systemQuantity||0)}</td><td class="num">${Number(i.difference||0)>0?'+':''}${Number(i.difference||0)}</td></tr>`;}).join('');
  const body=`<div class="report-meta"><div><b>Date:</b> ${esc(formatDate(data.session.countDate))}</div><div><b>Session:</b> ${esc(data.session.countSessionId)}</div><div><b>Type:</b> ${esc(data.session.countType)}</div><div><b>Counted By:</b> ${esc(data.session.countedBy||'')}</div><div><b>Checked By:</b> ${esc(data.session.verifiedBy||'')}</div><div><b>Approved By:</b> ${esc(data.session.approvedBy||'')}</div><div><b>Reference No.:</b> ${esc(data.session.referenceCode||'')}</div></div><table class="detail-table physical-count-print-table"><colgroup><col class="pc-col-no"><col class="pc-col-medicine"><col class="pc-col-units"><col class="pc-col-boxes"><col class="pc-col-pieces"><col class="pc-col-total"><col class="pc-col-system"><col class="pc-col-variance"></colgroup><thead><tr><th>No.</th><th>Medicine</th><th>Units/Box</th><th>Boxes</th><th>Pieces</th><th>Total Pieces</th><th>System Stock</th><th>Variance</th></tr></thead><tbody>${rows}</tbody></table><div style="margin-top:10px;font-size:8.5pt"><b>Note:</b> Physical counts are recorded for reconciliation; stock balances are not silently changed by this count.</div>`;
  printInventoryHtml(`Physical Count — ${data.session.countSessionId}`,body,true);
}

function printDedicatedPhysicalCountPreview() {
  collectDedicatedPhysicalCountRows();
  const rows = physicalCountRows.filter(r => r.totalPieces !== '').map((r,n)=>`<tr><td>${n+1}</td><td class="pc-medicine">${esc(r.medicineName)}</td><td class="num">${r.unitsPerPackage}</td><td class="num">${Number(r.boxes||0)}</td><td class="num">${Number(r.pieces||0)}</td><td class="num"><b>${Number(r.totalPieces)}</b></td><td class="num">${Number(r.systemPieces||0)}</td><td class="num">${Number(r.variance||0)>0?'+':''}${Number(r.variance||0)}</td></tr>`).join('');
  const body=`<div class="report-meta"><div><b>Date:</b> ${esc(invVal('pc_countDate'))}</div><div><b>Type:</b> ${esc(invVal('pc_countType'))}</div><div><b>Counted By:</b> ${esc(invVal('pc_countedBy'))}</div><div><b>Checked By:</b> ${esc(invVal('pc_checkedBy'))}</div><div><b>Approved By:</b> ${esc(invVal('pc_approvedBy'))}</div><div><b>Reference No.:</b> ${esc(invVal('pc_reference'))}</div></div><table class="detail-table physical-count-print-table"><colgroup><col class="pc-col-no"><col class="pc-col-medicine"><col class="pc-col-units"><col class="pc-col-boxes"><col class="pc-col-pieces"><col class="pc-col-total"><col class="pc-col-system"><col class="pc-col-variance"></colgroup><thead><tr><th>No.</th><th>Medicine</th><th>Units/Box</th><th>Boxes</th><th>Pieces</th><th>Total Pieces</th><th>System Stock</th><th>Variance</th></tr></thead><tbody>${rows}</tbody></table>`;
  printInventoryHtml('Physical Count Sheet',body,true);
}
