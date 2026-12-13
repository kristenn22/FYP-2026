// Automated rubric scoring and lab-session trend analyzer for IncidentLab
const DEFAULT_WEIGHTS = {
    speed: 40,
    rpo: 40,
    completion: 20
};

function normalizeWeights(raw = {}) {
    const speed = Number(raw.speed);
    const rpo = Number(raw.rpo);
    const completion = Number(raw.completion);

    const valid =
        Number.isFinite(speed) &&
        Number.isFinite(rpo) &&
        Number.isFinite(completion) &&
        speed >= 0 &&
        rpo >= 0 &&
        completion >= 0 &&
        speed + rpo + completion > 0;

    if (!valid) {
        return { ...DEFAULT_WEIGHTS };
    }

    const total = speed + rpo + completion;
    const normSpeed = Math.round((speed / total) * 100);
    const normRpo = Math.round((rpo / total) * 100);
    const normCompletion = 100 - normSpeed - normRpo;

    return {
        speed: normSpeed,
        rpo: normRpo,
        completion: normCompletion
    };
}

function getLetterGrade(score) {
    if (score >= 85) return 'A';
    if (score >= 75) return 'B';
    if (score >= 65) return 'C';
    if (score >= 50) return 'D';
    return 'F';
}

function getStanding(score) {
    if (score >= 85) return 'Distinction';
    if (score >= 70) return 'Proficient';
    if (score >= 50) return 'Needs Review';
    return 'At Risk';
}

function gradeRecord(record, weights = DEFAULT_WEIGHTS) {
    const w = normalizeWeights(weights);
    const status = String(record.status || '').toLowerCase();
    const downtime = Number(record.downtimeMinutes) || 0;
    const dataLoss = Number(record.dataLossMinutes) || 0;
    const withinRpo = Boolean(record.withinLossTolerance) && dataLoss <= 30;

    // 1. Recovery completion ratio
    const completionRatio = status === 'recovered' ? 1 : status === 'recovering' ? 0.4 : 0;

    // 2. 30-min RPO compliance ratio
    let rpoRatio = 0;
    if (status !== 'failed') {
        if (withinRpo) {
            rpoRatio = 1;
        } else if (dataLoss <= 45) {
            rpoRatio = 0.35;
        }
    }

    // 3. Recovery speed ratio (based on downtime minutes)
    let speedRatio = 0;
    if (status !== 'failed') {
        if (downtime <= 15) speedRatio = 1;
        else if (downtime <= 30) speedRatio = 0.8;
        else if (downtime <= 45) speedRatio = 0.55;
        else speedRatio = 0.25;
    }

    const speedPoints = Number((w.speed * speedRatio).toFixed(1));
    const rpoPoints = Number((w.rpo * rpoRatio).toFixed(1));
    const completionPoints = Number((w.completion * completionRatio).toFixed(1));
    const score = Math.min(100, Math.round(speedPoints + rpoPoints + completionPoints));

    return {
        runId: record.id,
        vmName: record.vmName,
        score,
        grade: getLetterGrade(score),
        breakdown: {
            speedPoints,
            rpoPoints,
            completionPoints
        }
    };
}

function computeStudentGradebook(records, rawWeights = DEFAULT_WEIGHTS) {
    const weights = normalizeWeights(rawWeights);
    const vmBuckets = {};

    records.forEach((record) => {
        const graded = gradeRecord(record, weights);
        const key = record.vmName || 'Unknown VM';

        if (!vmBuckets[key]) {
            vmBuckets[key] = {
                vmName: key,
                ipAddress: record.ipAddress || 'N/A',
                runs: 0,
                recoveredRuns: 0,
                rpoPassRuns: 0,
                totalScore: 0,
                totalDowntime: 0
            };
        }

        const bucket = vmBuckets[key];
        bucket.runs += 1;
        bucket.totalScore += graded.score;
        bucket.totalDowntime += Number(record.downtimeMinutes) || 0;
        if (String(record.status || '').toLowerCase() === 'recovered') {
            bucket.recoveredRuns += 1;
        }
        if (Boolean(record.withinLossTolerance) && (Number(record.dataLossMinutes) || 0) <= 30) {
            bucket.rpoPassRuns += 1;
        }
    });

    const gradebook = Object.values(vmBuckets)
        .map((b) => {
            const avgScore = b.runs ? Math.round(b.totalScore / b.runs) : 0;
            const avgDowntimeMinutes = b.runs ? Number((b.totalDowntime / b.runs).toFixed(1)) : 0;
            const rpoPassRate = b.runs ? Number(((b.rpoPassRuns / b.runs) * 100).toFixed(1)) : 0;
            const recoveryRate = b.runs ? Number(((b.recoveredRuns / b.runs) * 100).toFixed(1)) : 0;

            return {
                vmName: b.vmName,
                ipAddress: b.ipAddress,
                runs: b.runs,
                avgDowntimeMinutes,
                rpoPassRate,
                recoveryRate,
                score: avgScore,
                grade: getLetterGrade(avgScore),
                standing: getStanding(avgScore)
            };
        })
        .sort((a, b) => b.score - a.score || a.avgDowntimeMinutes - b.avgDowntimeMinutes)
        .map((entry, idx) => ({
            rank: idx + 1,
            ...entry
        }));

    const classAverageScore = gradebook.length
        ? Number((gradebook.reduce((sum, g) => sum + g.score, 0) / gradebook.length).toFixed(1))
        : 0;

    return {
        weights,
        classAverageScore,
        classGrade: getLetterGrade(Math.round(classAverageScore)),
        atRiskCount: gradebook.filter((g) => g.score < 50).length,
        gradebook
    };
}

function computeSessionTrends(records, rawWeights = DEFAULT_WEIGHTS) {
    const weights = normalizeWeights(rawWeights);
    const sessionBuckets = {};

    records.forEach((record) => {
        const parsedDate = record.impactStart ? new Date(record.impactStart) : new Date();
        const dateKey = Number.isNaN(parsedDate.getTime())
            ? 'Unscheduled'
            : parsedDate.toISOString().slice(0, 10);

        if (!sessionBuckets[dateKey]) {
            sessionBuckets[dateKey] = {
                date: dateKey,
                runs: 0,
                recoveredRuns: 0,
                rpoPassRuns: 0,
                totalScore: 0,
                totalDowntime: 0
            };
        }

        const graded = gradeRecord(record, weights);
        const bucket = sessionBuckets[dateKey];
        bucket.runs += 1;
        bucket.totalScore += graded.score;
        bucket.totalDowntime += Number(record.downtimeMinutes) || 0;
        if (String(record.status || '').toLowerCase() === 'recovered') {
            bucket.recoveredRuns += 1;
        }
        if (Boolean(record.withinLossTolerance) && (Number(record.dataLossMinutes) || 0) <= 30) {
            bucket.rpoPassRuns += 1;
        }
    });

    const sessions = Object.values(sessionBuckets)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((s, index) => ({
            sessionNumber: index + 1,
            sessionLabel: `Lab Session ${index + 1} (${s.date})`,
            date: s.date,
            runs: s.runs,
            avgScore: Number((s.totalScore / s.runs).toFixed(1)),
            avgDowntimeMinutes: Number((s.totalDowntime / s.runs).toFixed(1)),
            rpoPassRate: Number(((s.rpoPassRuns / s.runs) * 100).toFixed(1)),
            recoveryRate: Number(((s.recoveredRuns / s.runs) * 100).toFixed(1))
        }));

    const improvementDelta =
        sessions.length >= 2
            ? Number((sessions[sessions.length - 1].avgScore - sessions[0].avgScore).toFixed(1))
            : 0;

    return {
        sessionCount: sessions.length,
        improvementDelta,
        sessions
    };
}

module.exports = {
    DEFAULT_WEIGHTS,
    normalizeWeights,
    getLetterGrade,
    gradeRecord,
    computeStudentGradebook,
    computeSessionTrends
};