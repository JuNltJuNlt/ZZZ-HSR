import { initMenu } from "../menu.js";
import { byId, create, image, wrapIndex } from "../tools.js";

const DATA_ROOT = "../../data/zzz/deadly";
const IMAGE_ROOT = "../../images/ZZZ%20images/monster";
const ELEMENT_ROOT = "../../images/ZZZ%20images/element";
const EMOTE_ROOT = "../../images/ZZZ%20images/emote";

let deadlyEntries = [];
let monstersData = [];
let bossHpData = [];
let indexData = null;
let chartInstance = null;
let bossChartInstance = null;
let finalChartInstance = null;

// ---- 持久化状态：刷新后不重置 ----
const STORAGE_KEY_NORMALIZE = "deadly_normalizeMode";
const STORAGE_KEY_SHOW_FINAL = "deadly_showFinal";

let normalizeMode = localStorage.getItem(STORAGE_KEY_NORMALIZE) === "true";
let showFinal = localStorage.getItem(STORAGE_KEY_SHOW_FINAL) === "true";

let appearanceVisible = false;
let appearanceSectionEl = null;

// 记录绝境图上一轮是否处于可见状态
let finalChartVisibleLast = false;

const text = {
    title: "危局强袭战",
    chartTotalTitle: "试炼总血量演化",
    chartBossTitle: "试炼Boss血量演化",
    chartFinalTitle: "绝境总血量演化",
    chartSubtitle: "妮可少女 玉衡杯数据库 yuhengcup.wiki",
    stageLabels: ["试炼一", "试炼二", "试炼三"],
};

const state = {
    scheduleIndex: 0,
};

const dataUrl = (fileName) => `${DATA_ROOT}/${fileName}`;

const fetchJson = async (fileName) => {
    const res = await fetch(dataUrl(fileName));
    if (!res.ok) throw new Error(`无法读取：${fileName}`);
    return res.json();
};

const loadData = async () => {
    indexData = await fetchJson("index.json");
    const mRes = await fetch('../../data/zzz/monsters.json');
    monstersData = (await mRes.json()).monsters;
    const bhRes = await fetch('../../data/zzz/boss_hp.json');
    bossHpData = (await bhRes.json()).monsters;
    deadlyEntries = await Promise.all(indexData.entries.map(f => fetchJson(f)));
};

const currentEntry = () => deadlyEntries[state.scheduleIndex];

const setSchedule = (index) => {
    state.scheduleIndex = wrapIndex(index, deadlyEntries.length);
    render();
};

// ---- 防御值校正表 ----
// 原始 JSON 中的 defense 为保留整数，实际应为保留一位小数。
// 运营者若遇到新的防御值，只需在此表中追加一行：原始整数 -> 实际小数。
const DEFENSE_CORRECTION_MAP = {
    476: 476.4,
    715: 714.6,
    953: 952.8,
    953: 952.8,   // 归一后显示值若被误当原始值传入，也归到基准
    1588: 1588.0,
    // 示例：2439: 2439.46,
};

// 将原始防御值校正为真实一位小数防御值
const correctDefense = (rawDefense) => {
    const key = Math.round(rawDefense || 0);
    return DEFENSE_CORRECTION_MAP[key] ?? (rawDefense || 0);
};

// ---- 归一化常量 ----
// 基准防御 952.8，U = 794 / (794 + 952.8) = 5/11 ≈ 0.4545454545...
const NORMALIZE_BASE_DEF = 952.8;
const NORMALIZE_U = 794 / (794 + NORMALIZE_BASE_DEF);
const NORMALIZED_DEF_DISPLAY = 953; // 归一后统一显示的防御（952.8 取整）

// 原防御是否在基准 952.8±3 范围内（未调整，防御数字保持蓝色）
const isBaseDefense = (defense) => Math.abs((defense || 0) - NORMALIZE_BASE_DEF) <= 3;

// 怪物实际防御系数 C = 794 / (794 + def)
const getDefenseCoefficient = (defense) => {
    return 794 / (794 + (defense || 0));
};

// 相对值 R = C / U
const getRelativeFactor = (defense) => {
    return getDefenseCoefficient(defense) / NORMALIZE_U;
};

// 归一后血量 = 原血量 / R（基准防御直接返回原血量，避免浮点误差）
const getAdjustedHp = (monster) => {
    const rawHp = monster.hp || 0;
    if (!normalizeMode) return rawHp;
    const def = correctDefense(monster.defense || 0);
    if (isBaseDefense(def)) return rawHp;
    return rawHp / getRelativeFactor(def);
};

// 归一后防御：所有怪物统一显示 953
const getAdjustedDef = (monster) => {
    if (!normalizeMode) return monster.defense || 0;
    return NORMALIZED_DEF_DISPLAY;
};

const getChartTitle = (baseTitle) => {
    return normalizeMode ? `${baseTitle}（血量归一）` : baseTitle;
};

const parseVersion = (label) => {
    const match = label.match(/^(\d+)\.(\d+)/);
    if (!match) return 0;
    return parseFloat(match[1] + '.' + match[2]);
};

const getAbnormalValue = (monster) => {
    const info = monstersData.find(m => m.name === monster.name) || {};
    let abnormal = info.stun || 0;

    const label = indexData.entries[state.scheduleIndex].replace('.json', '');
    const version = parseVersion(label);
    if (version >= 2.1) {
        abnormal = Math.round(abnormal * 1.1);
    }
    return abnormal;
};

const getBaseHp = (monsterName) => {
    const entry = bossHpData.find(m => m.name === monsterName);
    return entry ? entry.base_hp : 0;
};

// 血量百分比：始终按原始（未归一）血量计算
const getHpPercent = (monster, multiplier) => {
    const baseHp = getBaseHp(monster.name);
    if (!baseHp) return null;
    const rawHp = monster.hp || 0;
    const finalHp = rawHp * (monster.hp_ratio_sum ?? 1) * multiplier;
    const percent = Math.round((finalHp / multiplier / 247.95 / baseHp) * 100);
    return percent;
};

const renderHpPercent = (hpPercent) => {
    if (hpPercent === null) return null;
    return create("p", {
        style: { fontWeight: "bold", fontSize: "13px", margin: "2px 0" },
        children: [
            create("span", { text: "HP " }),
            create("span", { text: `${hpPercent}%`, style: { color: "#cc0000" } }),
        ],
    });
};

const renderScheduleSelect = () => {
    byId("scheduleSelect").replaceChildren(
        ...deadlyEntries.map((e, i) => create("option", {
            text: `${indexData.entries[i].replace('.json', '')} | ${e.deadly_name || ''}`,
            attrs: { value: i, selected: i === state.scheduleIndex },
        })),
    );
};

const renderScheduleHeader = () => {
    const e = currentEntry();
    byId("scheduleName").textContent = indexData.entries[state.scheduleIndex].replace('.json', '');
    byId("scheduleTime").textContent = e.time || "";
    byId("scheduleSelect").value = String(state.scheduleIndex);
};

const renderNormalizeToggle = () => {
    const contentEl = document.querySelector(".content");
    if (!contentEl) return;
    contentEl.style.position = "relative";

    // 容器：容纳两个开关，右上角纵向排列（只创建一次）
    let panelEl = document.getElementById("togglePanel");
    if (!panelEl) {
        panelEl = create("div", {
            id: "togglePanel",
            style: {
                position: "absolute",
                top: "10px",
                right: "20px",
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-end",
                gap: "8px",
                zIndex: "50",
            },
        });
        contentEl.appendChild(panelEl);
    }

    // ---- 血量归一 ----
    let normalizeEl = document.getElementById("normalizeToggle");
    if (!normalizeEl) {
        normalizeEl = create("div", {
            id: "normalizeToggle",
            style: {
                display: "flex",
                alignItems: "center",
                gap: "10px",
                fontSize: "18px",
                color: "#000",
                cursor: "pointer",
                userSelect: "none",
            },
            children: [
                create("span", { text: "血量归一", style: { fontWeight: "normal" } }),
                create("input", {
                    attrs: { type: "checkbox" },
                    style: { cursor: "pointer", width: "20px", height: "20px" },
                }),
            ],
        });
        normalizeEl.querySelector("input").addEventListener("change", (e) => {
            normalizeMode = e.target.checked;
            localStorage.setItem(STORAGE_KEY_NORMALIZE, String(normalizeMode));
            render();
        });
        panelEl.appendChild(normalizeEl);
    }
    normalizeEl.querySelector("input").checked = normalizeMode;

    // ---- 显示绝境 ----
    let finalEl = document.getElementById("finalToggle");
    if (!finalEl) {
        finalEl = create("div", {
            id: "finalToggle",
            style: {
                display: "flex",
                alignItems: "center",
                gap: "10px",
                fontSize: "18px",
                color: "#000",
                cursor: "pointer",
                userSelect: "none",
            },
            children: [
                create("span", { text: "显示绝境", style: { fontWeight: "normal" } }),
                create("input", {
                    attrs: { type: "checkbox" },
                    style: { cursor: "pointer", width: "20px", height: "20px" },
                }),
            ],
        });
        finalEl.querySelector("input").addEventListener("change", (e) => {
            showFinal = e.target.checked;
            localStorage.setItem(STORAGE_KEY_SHOW_FINAL, String(showFinal));
            render();
        });
        panelEl.appendChild(finalEl);
    }
    finalEl.querySelector("input").checked = showFinal;
};

const renderElementIcons = (elements = [], className = "elem_") =>
    elements.map(name => image(`${ELEMENT_ROOT}/${name}.webp`, className, name));

const renderWeaknessBars = (monster, abnormalValue) => {
    const isSkillPage = document.title.includes("拟境湮灭战");
    const monsterInfo = monstersData.find(m => m.name === monster.name) || {};

    const allWeakness = [...(monster.weakness || []), ...(monsterInfo.weakness || [])];
    const allResistance = [...(monster.resistance || []), ...(monsterInfo.resistance || [])];

    const mapItems = new Map();

    const parseItem = (str, isWeak) => {
        const cleanEl = str.replace(/\*/g, "");
        const starCount = (str.match(/\*/g) || []).length;
        const halfStars = Math.ceil(starCount / 2);
        const lines = halfStars + 1;

        if (!mapItems.has(cleanEl)) {
            mapItems.set(cleanEl, { element: cleanEl, type: isWeak ? "weak" : "resist", lines });
        } else {
            const existing = mapItems.get(cleanEl);
            if (isWeak) {
                existing.type = "weak";
                existing.lines = Math.max(existing.lines, lines);
            } else if (existing.type === "resist") {
                existing.lines = Math.max(existing.lines, lines);
            }
        }
    };

    allWeakness.forEach(el => parseItem(el, true));
    allResistance.forEach(el => parseItem(el, false));

    const items = Array.from(mapItems.values());

    if (items.length === 0 && !abnormalValue) {
        return create("div", {
            style: {
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                gap: "6px",
                marginTop: "4px",
                minHeight: "28px",
                visibility: "hidden",
            }
        });
    }

    return create("div", {
        style: { display: "flex", justifyContent: "center", alignItems: "center", gap: "6px", marginTop: "4px", minHeight: "28px" },
        children: [
            ...items.map(item => {
                let barColor = item.type === "weak" ? "#4CAF50" : "#C62828";
                if (isSkillPage) barColor = "#888888";

                const bars = create("div", {
                    style: {
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: "1px",
                        marginTop: "2px"
                    },
                    children: Array.from({ length: item.lines }).map(() =>
                        create("span", {
                            style: {
                                width: "14px",
                                height: "2px",
                                borderRadius: "1px",
                                backgroundColor: barColor,
                                display: "block"
                            }
                        })
                    )
                });

                const imgStyle = isSkillPage ? { filter: "grayscale(100%)" } : {};

                return create("div", {
                    style: { display: "flex", flexDirection: "column", alignItems: "center" },
                    children: [
                        image(`${ELEMENT_ROOT}/${item.element}.webp`, "elem_small", item.element, {
                            style: imgStyle,
                            error: "remove"
                        }),
                        bars
                    ]
                });
            }),
            abnormalValue ? create("span", {
                style: { color: "#6a1b9a", fontWeight: "bold", marginLeft: "4px" },
                text: String(abnormalValue)
            }) : null,
        ].filter(Boolean)
    });
};

const renderMonsterCard = (monster, stageLevel, multiplier = 8.74) => {
    const info = monstersData.find(m => m.name === monster.name) || {};
    const type = info.type || "S";
    const imagePath = `${IMAGE_ROOT}/${type}/${monster.name}.webp`;
    const hp = Math.round(getAdjustedHp(monster) * (monster.hp_ratio_sum ?? 1) * multiplier);
    const def = Math.round(getAdjustedDef(monster));
    const stun = Math.round(monster.stun || 0);
    // 归一模式且原防御（校正后）不在 952.8±3 范围内才显示绿色
    const defColor = (normalizeMode && !isBaseDefense(correctDefense(monster.defense || 0))) ? "#4CAF50" : "#2545ba";
    const img = image(imagePath, "monicon hasimg", monster.name);
    img.style.height = "180px";
    img.style.width = "auto";
    const nameLayer = create("div", { className: "monnameload hasimgname", children: [create("p", { text: monster.name })] });
    img.addEventListener("load", () => { nameLayer.style.display = "none"; });
    img.addEventListener("error", () => { img.style.opacity = "0"; img.classList.remove("hasimg"); nameLayer.classList.remove("hasimgname"); img.parentElement.classList.add("monicon"); });
    return create("span", {
        className: "monster_card hover-shadow", attrs: { "data-lv": stageLevel },
        children: [
            create("div", { className: "monleft", children: [img, nameLayer] }),
            renderWeaknessBars(monster, getAbnormalValue(monster)),
            create("div", { className: "monright", style: { textAlign: "center", marginTop: "4px" }, children: [
                create("span", { className: "monname_2", html: `<b><color style="color:#000000;">${stun}</color></b>` }),
                create("br"),
                create("span", { className: "monname_2", html: `<b><color style="color:#cc0000;">${hp}</color></b>` }),
                create("br"),
                create("span", { className: "monname_2", html: `<b><color style="color:${defColor};">${def}</color></b>` }),
            ]}),
        ],
    });
};

function processBossDesc(zoneData) {
    const allLines = [];

    if (zoneData.layer_buff) {
        Object.values(zoneData.layer_buff).forEach(buff => {
            if (buff && buff.desc && buff.desc.trim()) {
                const lines = buff.desc.split('\n').filter(l => l.trim());
                lines.forEach(l => allLines.push(l));
            }
        });
    }

    const suitLine = allLines.find(l => l.includes('适合') && l.includes('特性的代理人挑战'));
    const scoreLines = allLines.filter(l => l.includes('操作得分') || l.includes('可获得'));

    let result = '';
    if (suitLine) result += suitLine + '\n\n';
    const otherLines = allLines.filter(l => l !== suitLine && !scoreLines.includes(l));
    otherLines.forEach(l => result += l + '\n');
    if (scoreLines.length > 0) result += '\n';
    scoreLines.forEach(l => result += l + '\n');

    return result.trim();
}

const renderBossSection = (zoneData, letter, label, elements) => {
    let monster = null;

    if (zoneData.monsters && zoneData.monsters.length > 0) {
        monster = zoneData.monsters[0];
    }

    if (!monster && zoneData.layer_room) {
        const roomKeys = Object.keys(zoneData.layer_room);
        if (roomKeys.length > 0) {
            const room = zoneData.layer_room[roomKeys[0]];
            if (room && room.monsters && room.monsters.length > 0) {
                monster = room.monsters[0][0];
            }
        }
    }

    if (!monster && zoneData.monster_list) {
        const keys = Object.keys(zoneData.monster_list);
        if (keys.length > 0) {
            const rawMonster = zoneData.monster_list[keys[0]];
            if (rawMonster && rawMonster.stats) {
                monster = {
                    name: rawMonster.name,
                    hp: rawMonster.stats.hp,
                    defense: rawMonster.stats.defence,
                    stun: rawMonster.stats.stun,
                    hp_ratio_sum: 1,
                    weakness: zoneData.weakness || [],
                    resistance: []
                };
            }
        }
    }

    if (!monster) {
        const section = create("div", { className: letter, style: { display: "flex", flexDirection: "column", width: "100%" } });
        const recommend = create("div", { className: `${letter}_r` });
        recommend.appendChild(create("div", {
            children: [
                create("p", { text: `${label} Lv${zoneData.monster_level || 70}` }),
                ...renderElementIcons(elements, "elem_"),
                create("p", { text: text.chartSubtitle, style: { fontSize: "0.75em", color: "#0066FF", fontWeight: "normal" } }),
            ],
        }));
        section.appendChild(recommend);

        const lineup = create("div", { className: `${letter}_m` });
        lineup.appendChild(create("p", { text: "无怪物数据", style: { textAlign: "center", padding: "20px", color: "#999" } }));
        section.appendChild(lineup);

        const traitContainer = create("div", {
            className: `${letter}_b u_b`,
            style: {
                backgroundColor: "#27363E", color: "#eee", borderRadius: "5px", margin: "3px 0", padding: "14px",
                width: "100%", boxSizing: "border-box", textAlign: "left", display: "block",
            },
            children: [create("p", { text: "无机制说明", style: { lineHeight: "1.8", margin: "4px 0", fontSize: "14px", textAlign: "left", display: "block" } })],
        });
        section.appendChild(traitContainer);
        return section;
    }

    const hpPercent = getHpPercent(monster, 8.74);

    const section = create("div", { className: letter, style: { display: "flex", flexDirection: "column", width: "100%" } });
    const recommend = create("div", { className: `${letter}_r` });
    const lineup = create("div", { className: `${letter}_m` });

    recommend.appendChild(create("div", {
        children: [
            create("p", { text: monster.name }),
            ...renderElementIcons(elements, "elem_"),
            create("p", { text: text.chartSubtitle, style: { fontSize: "0.75em", color: "#0066FF", fontWeight: "normal" } }),
            renderHpPercent(hpPercent),
        ].filter(Boolean),
    }));

    if (!monster.weakness) monster.weakness = zoneData.weakness || [];
    if (!monster.resistance) monster.resistance = [];

    lineup.appendChild(create("div", { className: "wave_monsters", children: [renderMonsterCard(monster, zoneData.monster_level || 70, 8.74)] }));
    section.appendChild(recommend);
    section.appendChild(lineup);

    const combinedDesc = processBossDesc(zoneData);
    const html = combinedDesc
        .replace(/<color=([^>]+)>/g, '<color style="color:$1;">')
        .replace(/\n/g, '<br>')
        .replace(/^· /gm, '<br>· ')
        .replace(/^<br>/, '');

    const traitContainer = create("div", {
        className: `${letter}_b u_b`,
        style: {
            backgroundColor: "#27363E", color: "#eee", borderRadius: "5px", margin: "3px 0", padding: "14px",
            width: "100%", boxSizing: "border-box", textAlign: "left", display: "block",
        },
        children: [
            create("p", { html: html || "无机制说明", style: { lineHeight: "1.8", margin: "4px 0", fontSize: "14px", textAlign: "left", display: "block" } })
        ],
    });
    section.appendChild(traitContainer);

    return section;
};

const renderAllBosses = () => {
    const entry = currentEntry();
    const zone = entry.normal_zone || entry.zone || {};
    const zoneKeys = Object.keys(zone).sort();
    const container = byId("deadlyLayout");
    container.replaceChildren();

    const bossColors = ["u", "l", "t"];
    const allSharedBuffs = [];
    const sections = [];

    const bossRow = create("div", {
        className: "u_l",
        style: {
            display: "flex",
            justifyContent: "center",
            gap: "24px",
            position: "relative",
            width: "100%",
            padding: "0 40px",
            boxSizing: "border-box",
            flexWrap: "nowrap",
        }
    });

    zoneKeys.forEach((zk, i) => {
        const zoneData = zone[zk];
        const elements = zoneData.weakness || [];
        if (zoneData.layer_room) {
            const roomValues = Object.values(zoneData.layer_room);
            if (roomValues.length > 0 && roomValues[0].weakness) {
                elements.push(...roomValues[0].weakness);
            }
        }
        const label = text.stageLabels[i] || `第${i+1}间`;

        const wrapper = create("div", {
            style: {
                flex: "0 0 auto",
                width: "calc(33.33% - 16px)",
                minWidth: "280px",
                maxWidth: "420px",
                display: "flex",
                flexDirection: "column",
            }
        });
        const section = renderBossSection(zoneData, bossColors[i], label, elements);
        sections.push({ section, wrapper, index: i });
        wrapper.appendChild(section);
        bossRow.appendChild(wrapper);

        if (zoneData.selectable_buff) {
            Object.values(zoneData.selectable_buff).forEach(b => {
                const exists = allSharedBuffs.find(x => x.desc === b.desc && x.title === b.title);
                if (!exists) {
                    allSharedBuffs.push(b);
                }
            });
        }
    });
    container.appendChild(bossRow);

    setTimeout(() => {
        const traitBoxes = sections.map(s => s.section.querySelector(`.u_b`));
        const validBoxes = traitBoxes.filter(b => b !== null);
        if (validBoxes.length > 0) {
            const maxH = Math.max(...validBoxes.map(b => b.offsetHeight || 0));
            validBoxes.forEach(b => { if (b) b.style.minHeight = maxH + "px"; });
        }
    }, 100);

    if (allSharedBuffs.length > 0) {
        const sharedBuffBox = create("div", {
            className: "shared-buff-box",
            style: {
                backgroundColor: "#27363E",
                color: "#eeeeee",
                borderRadius: "5px",
                margin: "16px 0 10px 0",
                padding: "20px",
                lineHeight: "1.8",
                display: "block",
                boxSizing: "border-box",
            },
            children: allSharedBuffs.map(buff => {
                const descHtml = buff.desc
                    .replace(/<color=([^>]+)>/g, '<color style="color:$1;">')
                    .split('\n')
                    .map(line => line.trim())
                    .filter(Boolean)
                    .map(line => line.replace(/^· /, '·&nbsp;'))
                    .join('<br>');

                return create("p", {
                    html: `<b>${buff.title}</b><br><span style="font-size:14px;">${descHtml}</span>`,
                    style: { margin: "0 0 15px 0", textAlign: "left", display: "block" }
                });
            }),
        });
        container.appendChild(sharedBuffBox);

        setTimeout(() => {
            const allWrappers = bossRow.children;
            const firstWrapper = allWrappers[0];
            const lastWrapper = allWrappers[allWrappers.length - 1];

            if (firstWrapper && lastWrapper && allWrappers.length >= 3) {
                const containerRect = container.getBoundingClientRect();
                const firstRect = firstWrapper.getBoundingClientRect();
                const lastRect = lastWrapper.getBoundingClientRect();

                const leftOffset = firstRect.left - containerRect.left;
                const rightEdge = lastRect.right - containerRect.left;
                const totalWidth = rightEdge - leftOffset;

                sharedBuffBox.style.marginLeft = leftOffset + "px";
                sharedBuffBox.style.width = totalWidth + "px";
                sharedBuffBox.style.maxWidth = "none";
            }
        }, 300);
    }
};

// ---- 找到用于展示绝境的期数：优先当前期，其次最新有绝境的期数 ----
const resolveFinalEntryIndex = () => {
    const cur = currentEntry();
    if (cur && cur.final_zone && Object.keys(cur.final_zone).length > 0) {
        return state.scheduleIndex;
    }
    // 回退：从后往前找最新有绝境的期数
    for (let i = deadlyEntries.length - 1; i >= 0; i--) {
        const e = deadlyEntries[i];
        if (e && e.final_zone && Object.keys(e.final_zone).length > 0) {
            return i;
        }
    }
    return -1;
};

const renderFinalSection = () => {
    const container = document.getElementById("finalSection");
    if (!container) return;

    // 未开启显示绝境：只隐藏，不清空、不重建
    if (!showFinal) {
        container.style.display = "none";
        return;
    }

    const finalIdx = resolveFinalEntryIndex();
    if (finalIdx < 0) {
        container.style.display = "none";
        container.replaceChildren();
        return;
    }

    const finalEntry = deadlyEntries[finalIdx];
    const finalZone = finalEntry.final_zone;
    if (!finalZone || Object.keys(finalZone).length === 0) {
        container.style.display = "none";
        container.replaceChildren();
        return;
    }

    container.style.display = "";
    container.replaceChildren();

    // 如果当前期没有绝境，但展示的是回退期数，加一行提示
    const isFallback = finalIdx !== state.scheduleIndex;
    if (isFallback) {
        container.appendChild(create("div", {
            style: {
                textAlign: "center",
                color: "#666",
                fontSize: "14px",
                marginBottom: "8px",
            },
            text: `当前期无绝境，显示最新绝境：${indexData.entries[finalIdx].replace('.json', '')} | ${finalEntry.deadly_name || ''}`,
        }));
    }

    const finalKeys = Object.keys(finalZone).sort();
    finalKeys.forEach(fk => {
        const zoneData = finalZone[fk];
        const monster = zoneData.monsters?.[0];
        if (!monster) return;

        const hpPercent = getHpPercent(monster, 15.8);

        const leftCol = create("div", {
            style: {
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                flex: "0 0 auto",
                marginTop: "40px",
            }
        });

        const recommend = create("div", { className: "u_r" });
        recommend.appendChild(create("div", {
            children: [
                create("p", { text: monster.name }),
                ...renderElementIcons(zoneData.weakness || [], "elem_"),
                create("p", { text: text.chartSubtitle, style: { fontSize: "0.75em", color: "#0066FF", fontWeight: "normal" } }),
                renderHpPercent(hpPercent),
            ].filter(Boolean),
        }));
        leftCol.appendChild(recommend);

        const lineup = create("div", { className: "u_m" });
        lineup.appendChild(create("div", { className: "wave_monsters", children: [
            renderMonsterCard(monster, zoneData.monster_level || 70, 15.8)
        ]}));
        leftCol.appendChild(lineup);

        const combinedDesc = processBossDesc(zoneData);
        const html = combinedDesc
            .replace(/<color=([^>]+)>/g, '<color style="color:$1;">')
            .replace(/\n/g, '<br>')
            .replace(/^· /gm, '<br>· ')
            .replace(/^<br>/, '');

        const rightCol = create("div", {
            className: "u_b",
            style: {
                flex: "0 0 auto",
                width: "480px",
                backgroundColor: "#27363E",
                color: "#eee",
                borderRadius: "5px",
                padding: "14px",
                lineHeight: "1.8",
                fontSize: "14px",
                textAlign: "left",
            },
            children: [
                create("p", { html: html || "无机制说明", style: { margin: "4px 0" } })
            ]
        });

        const row = create("div", {
            style: {
                display: "flex",
                gap: "20px",
                alignItems: "flex-start",
                justifyContent: "center",
                width: "100%",
            },
            children: [leftCol, rightCol]
        });

        container.appendChild(row);

        setTimeout(() => {
            const subtitleEl = leftCol.querySelector('.u_r p:nth-child(3)');
            if (subtitleEl) {
                const recommendRect = recommend.getBoundingClientRect();
                const subtitleRect = subtitleEl.getBoundingClientRect();
                const offsetToSubtitle = subtitleRect.bottom - recommendRect.top;
                rightCol.style.marginTop = offsetToSubtitle + "px";
            }
        }, 100);
    });
};

const getMonsterListFromZoneData = (zd) => {
    let monsters = [];
    if (zd.monsters && zd.monsters.length > 0) {
        monsters = zd.monsters;
    } else if (zd.layer_room) {
        for (const rk of Object.keys(zd.layer_room)) {
            const room = zd.layer_room[rk];
            if (room && room.monsters) {
                room.monsters.forEach(w => w.forEach(m => monsters.push(m)));
            }
        }
    } else if (zd.monster_list) {
        monsters = Object.values(zd.monster_list).map(m => ({
            hp: m.stats?.hp || 0,
            defense: m.stats?.defence || 0,
            hp_ratio_sum: 1
        }));
    }
    return monsters;
};

const getFinalChartContainer = () => {
    const chartEl = document.getElementById("finalChart");
    return chartEl ? chartEl.parentElement : null;
};

const disposeFinalChart = () => {
    if (finalChartInstance && !finalChartInstance.isDisposed()) {
        finalChartInstance.dispose();
    }
    finalChartInstance = null;
};

const renderCharts = () => {
    const entries = deadlyEntries.slice().reverse();
    const labels = entries.map(e => indexData.entries[deadlyEntries.indexOf(e)].replace('.json', ''));

    // ---- 总血量图 ----
    const totalData = entries.map(e => {
        const zone = e.normal_zone || e.zone || {};
        let total = 0;
        for (const zk of Object.keys(zone)) {
            const zd = zone[zk];
            const monsters = getMonsterListFromZoneData(zd);
            monsters.forEach(m => {
                total += getAdjustedHp(m) * (m.hp_ratio_sum || 1);
            });
        }
        return Math.round(total * 8.74);
    });

    // ---- 三 Boss 图 ----
    const bossData = [[], [], []];
    entries.forEach(e => {
        const zone = e.normal_zone || e.zone || {};
        const zoneKeys = Object.keys(zone).sort();

        for (let i = 0; i < 3; i++) {
            let bossHP = 0;
            if (i < zoneKeys.length) {
                const zd = zone[zoneKeys[i]];
                const monsters = getMonsterListFromZoneData(zd);
                monsters.forEach(m => {
                    bossHP += getAdjustedHp(m) * (m.hp_ratio_sum || 1);
                });
            }
            bossData[i].push(Math.round(bossHP * 8.74));
        }
    });

    // 这两个图始终复用实例，仅更新数据（保留 dataZoom）
    renderLineChart("chart", getChartTitle(text.chartTotalTitle), [{ name: "总血量", color: "#cc0000", data: totalData }], labels);
    renderLineChart("bossChart", getChartTitle(text.chartBossTitle), [
        { name: text.stageLabels[0], color: "#cc0000", data: bossData[0] },
        { name: text.stageLabels[1], color: "#2545ba", data: bossData[1] },
        { name: text.stageLabels[2], color: "#4CAF50", data: bossData[2] },
    ], labels);

    // ---- 绝境图：仅 showFinal 开启时展示 ----
    const finalChartEl = byId("finalChart");
    const finalChartContainer = getFinalChartContainer();

    if (!showFinal) {
        if (finalChartEl) finalChartEl.style.display = "none";
        if (finalChartContainer) {
            finalChartContainer.style.display = "none";
            finalChartContainer.style.height = "0";
            finalChartContainer.style.margin = "0";
            finalChartContainer.style.padding = "0";
        }
        // 不 dispose，保留实例，下次打开可直接复用
        finalChartVisibleLast = false;
        return;
    }

    const finalIdx = resolveFinalEntryIndex();
    const hasFinal = finalIdx >= 0;
    const wasVisible = finalChartVisibleLast;
    finalChartVisibleLast = hasFinal;

    if (!hasFinal) {
        if (finalChartEl) finalChartEl.style.display = "none";
        if (finalChartContainer) {
            finalChartContainer.style.display = "none";
            finalChartContainer.style.height = "0";
            finalChartContainer.style.margin = "0";
            finalChartContainer.style.padding = "0";
        }
        // 不 dispose
        return;
    }

    // 恢复显示
    if (finalChartEl) {
        finalChartEl.style.display = "";
        finalChartEl.style.width = "100%";
        finalChartEl.style.height = "600px";
    }
    if (finalChartContainer) {
        finalChartContainer.style.display = "";
        finalChartContainer.style.height = "";
        finalChartContainer.style.margin = "";
        finalChartContainer.style.padding = "";
    }

    // 仅在从"不可见"变为"可见"时销毁旧实例
    if (!wasVisible) {
        disposeFinalChart();
    }

    const finalEntries = entries.filter(e => e.final_zone && Object.keys(e.final_zone).length > 0);
    if (finalEntries.length > 0) {
        const finalLabels = finalEntries.map(e => indexData.entries[deadlyEntries.indexOf(e)].replace('.json', ''));
        const finalData = finalEntries.map(e => {
            const fz = e.final_zone;
            let total = 0;
            for (const fk of Object.keys(fz)) {
                const zd = fz[fk];
                if (zd.monsters) {
                    zd.monsters.forEach(m => {
                        total += getAdjustedHp(m) * (m.hp_ratio_sum || 1);
                    });
                }
            }
            return Math.round(total * 15.8);
        });

        renderLineChart("finalChart", getChartTitle(text.chartFinalTitle), [{ name: "绝境总血量", color: "#cc0000", data: finalData }], finalLabels);
    }
};

// ---- 关键修改：保留 dataZoom 缩放状态，不用 notMerge=true 全量重置 ----
const renderLineChart = (targetId, title, seriesData, labels) => {
    const chartElement = byId(targetId);
    if (!chartElement || !seriesData.length || !window.echarts) return;

    if (chartElement.style.display !== "none") {
        chartElement.style.width = "100%";
        chartElement.style.height = "600px";
    }

    let currentInstance;
    if (targetId === "chart") currentInstance = chartInstance;
    else if (targetId === "bossChart") currentInstance = bossChartInstance;
    else currentInstance = finalChartInstance;

    // 实例已存在：只更新数据，保留当前 dataZoom 缩放
    if (currentInstance && !currentInstance.isDisposed()) {
        currentInstance.resize();

        const currentOption = currentInstance.getOption();
        const currentStart = currentOption?.dataZoom?.[0]?.start ?? 0;
        const currentEnd = currentOption?.dataZoom?.[0]?.end ?? 100;

        currentInstance.setOption({
            title: { text: title, subtext: text.chartSubtitle, left: "center", textStyle: { color: "#000" }, subtextStyle: { color: "#2545ba" }, top: "8%" },
            tooltip: { trigger: "axis" },
            grid: { left: "3%", right: "4%", top: "22%", containLabel: true },
            toolbox: { feature: { saveAsImage: {} }, right: "75%", top: "10%" },
            xAxis: { type: "category", data: labels, axisLabel: { color: "#000", interval: 0, rotate: 45, fontSize: 10 } },
            yAxis: { type: "value" },
            legend: { data: seriesData.map(s => s.name), top: "16%" },
            series: seriesData.map(s => ({ name: s.name, type: "line", data: s.data, lineStyle: { color: s.color }, itemStyle: { color: s.color } })),
            dataZoom: [{ type: "slider", start: currentStart, end: currentEnd }],
        }, { replaceMerge: ['series'] });
        return;
    }

    // 实例不存在：初始化
    const newInstance = window.echarts.init(chartElement);
    if (targetId === "chart") chartInstance = newInstance;
    else if (targetId === "bossChart") bossChartInstance = newInstance;
    else finalChartInstance = newInstance;

    newInstance.setOption({
        title: { text: title, subtext: text.chartSubtitle, left: "center", textStyle: { color: "#000" }, subtextStyle: { color: "#2545ba" }, top: "8%" },
        tooltip: { trigger: "axis" },
        grid: { left: "3%", right: "4%", top: "22%", containLabel: true },
        toolbox: { feature: { saveAsImage: {} }, right: "75%", top: "10%" },
        xAxis: { type: "category", data: labels, axisLabel: { color: "#000", interval: 0, rotate: 45, fontSize: 10 } },
        yAxis: { type: "value" },
        legend: { data: seriesData.map(s => s.name), top: "16%" },
        series: seriesData.map(s => ({ name: s.name, type: "line", data: s.data, lineStyle: { color: s.color }, itemStyle: { color: s.color } })),
        dataZoom: [{ type: "slider", start: 0, end: 100 }],
    }, true);
};

// ==================== 强敌登场次数 ====================

const getSortedEntryIndices = () => {
    return indexData.entries
        .map((label, idx) => ({ idx, version: parseVersion(label.replace('.json', '')) }))
        .sort((a, b) => a.version - b.version)
        .map(item => item.idx);
};

const collectMonsterAppearances = () => {
    const map = new Map();
    const sortedIndices = getSortedEntryIndices();

    sortedIndices.forEach((entryIdx, order) => {
        const entry = deadlyEntries[entryIdx];

        const processZone = (zone, multiplier) => {
            if (!zone) return;
            for (const zk of Object.keys(zone)) {
                const zd = zone[zk];
                let monsters = [];
                if (zd.monsters?.length > 0) {
                    monsters = zd.monsters;
                } else if (zd.layer_room) {
                    for (const rk of Object.keys(zd.layer_room)) {
                        const room = zd.layer_room[rk];
                        if (room?.monsters) room.monsters.forEach(w => w.forEach(m => monsters.push(m)));
                    }
                } else if (zd.monster_list) {
                    monsters = Object.values(zd.monster_list).map(m => ({
                        name: m.name,
                        hp: m.stats?.hp || 0,
                        defense: m.stats?.defence || 0,
                        stun: m.stats?.stun || 0,
                        hp_ratio_sum: 1,
                        weakness: [],
                        resistance: []
                    }));
                }
                monsters.forEach(m => {
                    if (!m.name) return;
                    const rawHp = getAdjustedHp(m);
                    const totalHp = Math.round(rawHp * (m.hp_ratio_sum ?? 1) * multiplier);
                    const def = Math.round(getAdjustedDef(m));
                    if (!map.has(m.name)) map.set(m.name, []);
                    const arr = map.get(m.name);
                    const existing = arr.find(r => r.order === order);
                    if (existing) {
                        existing.hp += totalHp;
                        existing.count += 1;
                        existing.defense = def;
                    } else {
                        arr.push({ order, hp: totalHp, count: 1, defense: def });
                    }
                });
            }
        };

        processZone(entry.normal_zone || entry.zone || {}, 8.74);
        processZone(entry.final_zone, 15.8);
    });

    map.forEach(records => records.sort((a, b) => a.order - b.order));
    return map;
};

const renderAppearanceCard = (monsterName, records) => {
    const info = monstersData.find(m => m.name === monsterName) || {};
    const type = info.type || "S";
    const imagePath = `${IMAGE_ROOT}/${type}/${monsterName}.webp`;
    const firstHp = records[0]?.hp ?? 0;
    const lastHp = records[records.length - 1]?.hp ?? 0;
    const totalCount = records.reduce((sum, r) => sum + r.count, 0);
    const def = records[records.length - 1]?.defense ?? info.defense ?? 476;
    // 用 monstersData 里的原始防御（校正后）判断是否基准防御
    const rawDef = correctDefense(info.defense ?? 476);
    const defColor = (normalizeMode && !isBaseDefense(rawDef)) ? "#4CAF50" : "#2545ba";
    const abnormalValue = Math.round((info.stun || 0) * 1.1);

    const img = image(imagePath, "monicon hasimg", monsterName);
    img.style.height = "180px";
    img.style.width = "auto";
    const nameLayer = create("div", { className: "monnameload hasimgname", children: [create("p", { text: monsterName })] });
    img.addEventListener("load", () => { nameLayer.style.display = "none"; });
    img.addEventListener("error", () => { img.style.opacity = "0"; img.classList.remove("hasimg"); nameLayer.classList.remove("hasimgname"); img.parentElement.classList.add("monicon"); });

    const weaknessBars = renderWeaknessBars(
        { name: monsterName, weakness: info.weakness || [], resistance: info.resistance || [] },
        abnormalValue
    );

    const stun = info.stun || 0;

    return create("span", {
        className: "monster_card hover-shadow",
        children: [
            create("div", { className: "monleft", children: [img, nameLayer] }),
            weaknessBars,
            create("div", { className: "monright", style: { textAlign: "center", marginTop: "4px" }, children: [
                create("span", { className: "monname_2", html: `<b><color style="color:#000000;">${stun}</color></b>` }),
                create("br"),
                create("span", { className: "monname_2", html: `<b><color style="color:#cc0000;">${firstHp} → ${lastHp}</color></b>` }),
                create("br"),
                create("span", { className: "monname_2", html: `<b><color style="color:${defColor};">${def}</color></b>` }),
                create("br"),
                create("span", { className: "monname_2", html: `<b><color style="color:#4CAF50;">登场 ${totalCount} 次</color></b>` }),
            ]}),
        ],
    });
};

const getAppearanceSection = () => {
    const all = document.querySelectorAll("#appearanceSection");
    if (all.length > 1) {
        for (let i = 1; i < all.length; i++) all[i].remove();
    }
    const existing = document.getElementById("appearanceSection");
    if (existing) {
        appearanceSectionEl = existing;
        return existing;
    }
    if (appearanceSectionEl && appearanceSectionEl.isConnected) {
        return appearanceSectionEl;
    }
    const el = create("div", { id: "appearanceSection" });
    const contentEl = document.querySelector(".content");
    if (contentEl) {
        const downloadBtn = contentEl.querySelector("#downloadBtn");
        const layout = contentEl.querySelector("#deadlyLayout");
        if (downloadBtn) {
            const btnGroup = downloadBtn.parentElement;
            if (btnGroup && btnGroup.parentElement === contentEl) {
                contentEl.insertBefore(el, btnGroup.nextSibling);
            } else if (layout) {
                contentEl.insertBefore(el, layout);
            } else {
                contentEl.appendChild(el);
            }
        } else if (layout) {
            contentEl.insertBefore(el, layout);
        } else {
            contentEl.appendChild(el);
        }
    } else {
        document.body.appendChild(el);
    }
    appearanceSectionEl = el;
    return el;
};

const renderAppearanceSection = () => {
    const sectionEl = getAppearanceSection();
    sectionEl.innerHTML = "";

    const map = collectMonsterAppearances();

    const sorted = Array.from(map.entries()).sort((a, b) => {
        const ca = a[1].reduce((s, r) => s + r.count, 0);
        const cb = b[1].reduce((s, r) => s + r.count, 0);
        if (cb !== ca) return cb - ca;
        return a[0].localeCompare(b[0]);
    });

    if (sorted.length === 0) {
        sectionEl.appendChild(create("div", {
            style: { textAlign: "center", color: "#999", padding: "30px" },
            text: "暂无强敌登场记录"
        }));
        return;
    }

    const grid = create("div", {
        style: {
            display: "grid",
            gridTemplateColumns: "repeat(6, 1fr)",
            gap: "12px",
            justifyItems: "center",
            marginTop: "16px",
        }
    });

    sorted.forEach(([name, records]) => {
        grid.appendChild(renderAppearanceCard(name, records));
    });

    sectionEl.appendChild(create("div", {
        style: { fontSize: "22px", fontWeight: "bold", textAlign: "center", margin: "20px 0 10px", color: "#222" },
        text: "强敌登场次数"
    }));
    sectionEl.appendChild(grid);
};

const toggleAppearanceSection = () => {
    appearanceVisible = !appearanceVisible;

    const sectionEl = getAppearanceSection();

    if (appearanceVisible) {
        renderAppearanceSection();
        sectionEl.style.display = "";
    } else {
        sectionEl.innerHTML = "";
        sectionEl.style.display = "none";
    }

    const btn = document.getElementById("appearanceToggleBtn");
    if (btn) {
        btn.textContent = appearanceVisible ? "收起强敌登场次数" : "强敌登场次数";
    }
};

const initAppearanceButton = () => {
    const downloadBtn = byId("downloadBtn");
    if (!downloadBtn || byId("appearanceToggleBtn")) return;

    const parent = downloadBtn.parentElement;
    if (parent) {
        parent.style.display = "flex";
        parent.style.justifyContent = "center";
        parent.style.alignItems = "center";
        parent.style.gap = "16px";
    }

    const clone = downloadBtn.cloneNode(true);
    clone.id = "appearanceToggleBtn";
    clone.textContent = "强敌登场次数";
    if (clone.tagName.toLowerCase() === "a") {
        clone.removeAttribute("download");
        clone.href = "javascript:void(0)";
    }

    const computed = window.getComputedStyle(downloadBtn);
    clone.style.height = computed.height;
    clone.style.paddingTop = computed.paddingTop;
    clone.style.paddingBottom = computed.paddingBottom;
    clone.style.paddingLeft = computed.paddingLeft;
    clone.style.paddingRight = computed.paddingRight;
    clone.style.lineHeight = computed.lineHeight;
    clone.style.fontSize = computed.fontSize;
    clone.style.display = computed.display;
    clone.style.boxSizing = computed.boxSizing;
    clone.style.alignSelf = "center";
    clone.style.textAlign = "center";
    if (computed.display === "inline-block" || computed.display === "block") {
        clone.style.lineHeight = computed.height;
    }
    if (computed.display === "flex" || computed.display === "inline-flex") {
        clone.style.alignItems = "center";
        clone.style.justifyContent = "center";
    }

    clone.addEventListener("click", (e) => {
        e.preventDefault();
        toggleAppearanceSection();
    });

    downloadBtn.insertAdjacentElement("afterend", clone);
};

// ==================== render ====================

const render = () => {
    renderScheduleSelect();
    renderScheduleHeader();
    renderNormalizeToggle();
    renderAllBosses();
    renderFinalSection();
    renderCharts();

    if (appearanceVisible) {
        renderAppearanceSection();
        const sectionEl = getAppearanceSection();
        if (sectionEl) sectionEl.style.display = "";
    }

    initAppearanceButton();
};

const bindEvents = () => {
    byId("prevSchedule").addEventListener("click", () => setSchedule(state.scheduleIndex + 1));
    byId("nextSchedule").addEventListener("click", () => setSchedule(state.scheduleIndex - 1));
    byId("scheduleSelect").addEventListener("change", e => setSchedule(Number(e.target.value)));
    byId("downloadBtn").addEventListener("click", (e) => {
        e.preventDefault();
        const container = document.querySelector("container");
        const content = document.querySelector(".content");
        const origStyle = container.getAttribute("style") || "";
        const bodyOrigStyle = document.body.getAttribute("style") || "";
        const contentOrigStyle = content.getAttribute("style") || "";

        container.style.overflow = "visible";
        container.style.height = "auto";
        document.body.style.overflow = "visible";
        document.body.style.height = "auto";
        content.style.overflow = "visible";
        content.style.height = "auto";

        const dl = byId("downloadBtn");
        dl.style.display = "none";
        const toggleBtn = byId("appearanceToggleBtn");
        if (toggleBtn) toggleBtn.style.display = "none";

        setTimeout(() => {
            if (chartInstance && !chartInstance.isDisposed()) chartInstance.resize();
            if (bossChartInstance && !bossChartInstance.isDisposed()) bossChartInstance.resize();
            if (finalChartInstance && !finalChartInstance.isDisposed()) finalChartInstance.resize();

            requestAnimationFrame(() => {
                html2canvas(content, {
                    scale: 2,
                    backgroundColor: "#ffffff",
                    useCORS: true,
                }).then(canvas => {
                    const a = document.createElement("a");
                    a.download = `危局强袭战_${currentEntry().deadly_name || ''}.png`;
                    a.href = canvas.toDataURL("image/png");
                    a.click();
                    container.setAttribute("style", origStyle);
                    document.body.setAttribute("style", bodyOrigStyle);
                    content.setAttribute("style", contentOrigStyle);
                    dl.style.display = "";
                    if (toggleBtn) toggleBtn.style.display = "";
                });
            });
        }, 500);
    });
    document.body.addEventListener("mouseenter", (event) => {
        const card = event.target.closest(".monster_card");
        if (!card) return;
        card.querySelectorAll(".hasimgname").forEach(node => node.style.display = "");
        card.querySelectorAll(".hasimg").forEach(node => node.style.opacity = "0.2");
    }, true);
    document.body.addEventListener("mouseleave", (event) => {
        const card = event.target.closest(".monster_card");
        if (!card) return;
        card.querySelectorAll(".hasimgname").forEach(node => node.style.display = "none");
        card.querySelectorAll(".hasimg").forEach(node => node.style.opacity = "1");
    }, true);
};

const init = async () => {
    initMenu();
    await loadData();
    bindEvents();
    state.scheduleIndex = 0;
    render();
};

init().catch(console.error);