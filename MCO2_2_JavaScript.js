/**
********************
Last names: Conducto, Marquez, Ocampo
Language: JavaScript
Paradigm(s): Functional programming, procedural prorgramming, oop, declaractive programming
********************
*/

import * as aq from "arquero";
import fs from "fs";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc.js";
import isSameOrBefore from "dayjs/plugin/isSameOrBefore.js";
import isSameOrAfter from "dayjs/plugin/isSameOrAfter.js";
import _ from "lodash";
import readline from "readline";

dayjs.extend(utc);
dayjs.extend(isSameOrBefore);
dayjs.extend(isSameOrAfter);

const INPUT_PATH = "dpwh_flood_control_projects.csv";

const log = (msg) => {
    console.log(msg);
};

const toNumber = (v) => {
    if (v == null || v === "") return null;
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    const cleaned = String(v).replace(/[^0-9.-]/g, "");
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
};

const convertDateToISO = (dateObj) => {
    if (!dateObj) return null;
    if (dateObj instanceof Date && !isNaN(dateObj)) return dateObj.toISOString();
    const d = dayjs(dateObj);
    return d.isValid() ? d.toISOString() : null;
};

const convertToNumber = (v) => {
    if (v == null) return null;
    const cleaned = String(v).replace(/[^0-9.]/g, "");
    if (cleaned.trim() === "") return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
};

const calculateDelayDays = (startDateISO, endDateISO) => {
    if (!startDateISO || !endDateISO) return null;
    return dayjs(endDateISO).diff(dayjs(startDateISO), "day") || null;
};

const fmtNum = (v) => {
    if (v === null || v === undefined || Number.isNaN(v)) return "";
    return Number(v).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
};

const toNumberEsc = aq.escape(toNumber);

aq.addFunction('calculateDelayDays', calculateDelayDays);
aq.addFunction('fmtNum', fmtNum);
aq.addFunction('convertDateToISO', convertDateToISO);
aq.addFunction('convertToNumber', convertToNumber);

let csv = null;
let tbl = null;
let originalRowCount = 0;
let errorCount = 0;
let fileLoaded = false;

function loadFile() {
    log("Reading CSV file...");
    csv = fs.readFileSync(INPUT_PATH, "utf8");
    tbl = aq.fromCSV(csv);
    originalRowCount = tbl.numRows();
    log(`Total rows read: ${originalRowCount}`);

    const rename = {};
    tbl.columnNames().forEach((c) => {
        const nc = c.replace(/\s+/g, "").trim();
        if (nc !== c) rename[c] = nc;
    });
    if (Object.keys(rename).length > 0) tbl = tbl.rename(rename);

    log("Validating and converting columns...");
    errorCount = 0;
    tbl = tbl
        .derive({
            ApprovedBudgetForContract_raw: (d) => d.ApprovedBudgetForContract,
            ContractCost_raw: (d) => d.ContractCost,
            ApprovedBudgetForContract: (d) => aq.op.convertToNumber(d.ApprovedBudgetForContract),
            ContractCost: (d) => aq.op.convertToNumber(d.ContractCost),
            StartDate_raw: (d) => d.StartDate,
            ActualCompletionDate_raw: (d) => d.ActualCompletionDate,
            StartDate_parsed: (d) => aq.op.convertDateToISO(d.StartDate),
            ActualCompletionDate_parsed: (d) => aq.op.convertDateToISO(d.ActualCompletionDate),
        })
        .reify();

    tbl.objects().forEach((row, idx) => {
        if (row.ApprovedBudgetForContract == null) {
            console.log(`Row ${idx + 1} invalid number: ABC = ${row.ApprovedBudgetForContract_raw}`);
            errorCount++;
        }
        if (row.ContractCost == null) {
            console.log(`Row ${idx + 1} invalid number: ContractCost = ${row.ContractCost_raw}`);
            errorCount++;
        }
        if (!row.StartDate_parsed) {
            console.log(`Row ${idx + 1} invalid date: StartDate = ${row.StartDate_raw}`);
            errorCount++;
        }
        if (!row.ActualCompletionDate_parsed) {
            console.log(`Row ${idx + 1} invalid date: ActualCompletionDate = ${row.ActualCompletionDate_raw}`);
            errorCount++;
        }
    });
    log("Validation done.");
    const filteredCount = tbl.filter((d) => d.FundingYear >= 2021 && d.FundingYear <= 2023).numRows();
    log(`Rows after year filtering (2021-2023): ${filteredCount}`);
    fileLoaded = true;
}

function generateReports() {
    if (!fileLoaded) {
        log("You must load the file first (option 1) before generating reports.");
        showMenu();
        return;
    }
    log("Processing location coordinates...");
    const missingCoords = tbl.objects().filter(row => 
        row.ProjectLatitude == null || row.ProjectLongitude == null
    ).length;
    if (missingCoords > 0) {
        log(`Found ${missingCoords} rows with missing coordinates. Imputing using provincial averages...`);
        const provinceCoords = tbl
            .filter(d => d.ProjectLatitude != null && d.ProjectLongitude != null)
            .groupby("Province")
            .rollup({
                avgLat: d => aq.op.mean(d.ProjectLatitude),
                avgLong: d => aq.op.mean(d.ProjectLongitude)
            });
        tbl = tbl.join(provinceCoords, "Province")
            .derive({
                ProjectLatitude: (d) => d.ProjectLatitude != null ? d.ProjectLatitude : d.avgLat,
                ProjectLongitude: (d) => d.ProjectLongitude != null ? d.ProjectLongitude : d.avgLong
            })
            .select(aq.not("avgLat", "avgLong"));
        log("Coordinate imputation completed.");
    } else {
        log("No missing coordinates found.");
    }
    errorCount += missingCoords;
    tbl = tbl.filter((d) => d.FundingYear >= 2021 && d.FundingYear <= 2023);
    log(`Rows after year filtering (2021-2023): ${tbl.numRows()}`);
    tbl = tbl.derive({
        CostSavings: (d) =>
            d.ApprovedBudgetForContract != null && d.ContractCost != null
            ? d.ApprovedBudgetForContract - d.ContractCost
            : null,
        CompletionDelayDays: (d) => aq.op.calculateDelayDays(d.StartDate_parsed, d.ActualCompletionDate_parsed),
    });
    const finalTable = tbl;
    log("Generating Report 1...");
    let r1 = tbl
        .derive({
            DelayOver30: (d) =>
            d.CompletionDelayDays != null && d.CompletionDelayDays > 30 ? 1 : 0,
        })
        .groupby(["Region", "MainIsland"])
        .rollup({
            TotalBudget: (d) => aq.op.sum(d.ApprovedBudgetForContract),
            MedianSavings: (d) => aq.op.median(d.CostSavings),
            AvgDelay: (d) => aq.op.mean(d.CompletionDelayDays),
            ProjectCount: (d) => aq.op.count(),
            PctDelayOver30: (d) => aq.op.mean(d.DelayOver30) * 100,
        })
        .derive({
            RawScore: (d) =>
            d.MedianSavings != null && d.AvgDelay != null && d.AvgDelay !== 0
                ? (d.MedianSavings / d.AvgDelay) * 100
                : null,
        })
        .reify();
    const rs = r1.array("RawScore").filter((x) => x != null);
    const min = Math.min(...rs);
    const max = Math.max(...rs);
    const range = max - min || 1;
    r1 = r1
        .params({ min: min, range: range })
        .derive({
            EfficiencyScore: (d, $) =>
            d.RawScore == null ? null : ((d.RawScore - $.min) / $.range) * 100,
        })
        .orderby(aq.desc("EfficiencyScore"))
        .derive({
            TotalBudget: (d) => aq.op.fmtNum(d.TotalBudget),
            MedianSavings: (d) => aq.op.fmtNum(d.MedianSavings),
            AvgDelay: (d) => aq.op.fmtNum(d.AvgDelay),
            PctDelayOver30: (d) => aq.op.fmtNum(d.PctDelayOver30),
            RawScore: (d) => aq.op.fmtNum(d.RawScore),
            EfficiencyScore: (d) => aq.op.fmtNum(d.EfficiencyScore),
        });
    fs.writeFileSync("Report 1 Regional Flood Mitigation Efficiency Summary.csv", r1.toCSV());
    log("Report 1 done.");
    log("Generating Report 2...");
    let r2 = tbl
        .groupby("Contractor")
        .rollup({
            TotalCost: (d) => aq.op.sum(d.ContractCost),
            TotalSavings: (d) => aq.op.sum(d.CostSavings),
            AvgDelay: (d) => aq.op.mean(d.CompletionDelayDays),
            NumProjects: (d) => aq.op.count(),
        })
        .filter((d) => d.NumProjects >= 5)
        .derive({
            ReliabilityIndex: (d) => {
            if (!d.TotalCost || d.TotalCost <= 0) return 0;
            const score = (1 - d.AvgDelay / 90) * (d.TotalSavings / d.TotalCost) * 100;
            return score > 100 ? 100 : score;
            },
        })
        .derive({
            RiskFlag: (d) => (d.ReliabilityIndex < 50 ? "High Risk" : ""),
        })
        .orderby(aq.desc("TotalCost"))
        .slice(0, 15)
        .derive({
            TotalCost: (d) => aq.op.fmtNum(d.TotalCost),
            TotalSavings: (d) => aq.op.fmtNum(d.TotalSavings),
            AvgDelay: (d) => aq.op.fmtNum(d.AvgDelay),
            ReliabilityIndex: (d) => aq.op.fmtNum(d.ReliabilityIndex),
        });
    fs.writeFileSync("Report 2 Top Contractors Performance Ranking.csv", r2.toCSV());
    log("Report 2 done.");
    log("Generating Report 3...");
    let r3 = tbl
        .derive({
            IsOverrun: (d) => d.CostSavings < 0 ? 1 : 0,
        })
        .groupby(["FundingYear", "TypeOfWork"])
        .rollup({
            AvgSavings: (d) => aq.op.mean(d.CostSavings),
            TotalProjects: (d) => aq.op.count(),
            OverrunCount: (d) => aq.op.sum(d.IsOverrun),
        })
        .derive({
            OverrunRate: (d) =>
            d.TotalProjects ? (d.OverrunCount / d.TotalProjects) * 100 : null,
        })
        .reify();
    const base = r3
        .filter((d) => d.FundingYear === 2021)
        .objects()
        .reduce((a, b) => ((a[b.TypeOfWork] = b.AvgSavings), a), {});
    r3 = r3
        .params({ base: base })
        .derive({
            YoYChange: (d, $) => {
            if ($.base[d.TypeOfWork] == null) return "";
            if ($.base[d.TypeOfWork] === 0) return "";
            const baseVal = $.base[d.TypeOfWork];
            const absBaseVal = baseVal < 0 ? -baseVal : baseVal;
            return ((d.AvgSavings - baseVal) / absBaseVal) * 100;
            },
        })
        .orderby("FundingYear", aq.desc("AvgSavings"))
        .derive({
            AvgSavings: (d) => aq.op.fmtNum(d.AvgSavings),
            OverrunRate: (d) => aq.op.fmtNum(d.OverrunRate),
            YoYChange: (d) => (d.YoYChange === "" ? "" : aq.op.fmtNum(d.YoYChange)),
        });
    fs.writeFileSync("Report 3 Annual Project Type Cost Overrun Trends.csv", r3.toCSV());
    log("Report 3 done.");
    log("Creating summary.json...");
    const globalAvgDelay = finalTable.rollup({
        avgDelay: d => aq.op.mean(d.CompletionDelayDays)
    }).get("avgDelay", 0);
    const summary = {
        totalProjects: finalTable.numRows(),
        totalContractors: _.uniq(finalTable.array("Contractor")).length,
        totalProvincesWithProjects: _.uniq(finalTable.array("Province").filter(p => p != null && p !== "" && p !== undefined)).length,
        globalAverageDelay: fmtNum(globalAvgDelay),
        totalSavings: fmtNum(finalTable.rollup({ total: d => aq.op.sum(d.CostSavings) }).get('total', 0))
    };
    fs.writeFileSync("summary.json", JSON.stringify(summary, null, 2));
    log("Pipeline complete!");
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });
    rl.question("Back to Report Selection (Y/N) : ", (answer) => {
        if (answer.trim().toUpperCase() === "Y") {
            rl.close();
            showMenu();
        } else {
            rl.close();
        }
    });
}

function showMenu() {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });
    log("Select Language Implementation:");
    log("[1] Load the file");
    log("[2] Generate Reports");
    rl.question("Enter your choice: ", (answer) => {
        if (answer === "1") {
            loadFile();
            rl.close();
            showMenu();
        } else if (answer === "2") {
            rl.close();
            generateReports();
        } else {
            log("Invalid choice. Please select 1 or 2.");
            rl.close();
        }
    });
}

showMenu();