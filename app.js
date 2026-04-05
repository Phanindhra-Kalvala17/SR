// Supabase Integration core
const SUPABASE_URL = 'https://jfnwnnordjpkxokltjtp.supabase.co';
const SUPABASE_KEY = 'sb_publishable_WmctyGuoHF5xu7b4TzgqnQ_hbq2VD9D';
// FIX 1: Lazy getter for Supabase Client to avoid CDN race conditions
function getSupabaseClient() {
    if (!window._supabaseClient) {
        if (!window.supabase) throw new Error("Supabase SDK not loaded");
        window._supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    }
    return window._supabaseClient;
}

// FIX 9: Toast notifications handler
function showToast(message, type = 'info', duration = 3000) {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), duration);
}

let GlobalState = {
    roster_employees: [],
    roster_leaves: {},
    roster_holidays: [],
    roster_history_map: {},
    roster_history_queues_map: {},
    roster_rotational_queue: []
};
let isSupabaseLoaded = false;

const Storage = {
    get(key, defaultVal) { 
        return GlobalState[key] !== undefined ? JSON.parse(JSON.stringify(GlobalState[key])) : defaultVal; 
    },
    set(key, val) { 
        GlobalState[key] = val;
        // FIX 8: Re-sync local values immediately preventing caching drift natively
        if (key === 'roster_employees') employees = Storage.get('roster_employees', []);
        if (key === 'roster_leaves') leaves = Storage.get('roster_leaves', {});
        if (key === 'roster_holidays') holidays = Storage.get('roster_holidays', []);

        if(isSupabaseLoaded) {
            let updateObj = {};
            updateObj[key] = val;
            getSupabaseClient().from('app_state').update(updateObj).eq('id', 1).then(({error}) => {
                if(error) console.error("Supabase sync error:", error);
            });
        }
    }
};

let employees = [];
let leaves = {}; 
let holidays = [];
let activeLeaveEmployee = null;

async function initAppCore() {
    let currentUserEmail = null;
    let isAdmin = false;
    
    try {
        const { data: { user }, error: authError } = await getSupabaseClient().auth.getUser();
        if (authError || !user) {
            window.location.href = 'login.html';
            return;
        }
        // FIX 5: Validate admin securely purely reading Supabase app_metadata
        isAdmin = user?.app_metadata?.role === 'admin';
        currentUserEmail = user.email;
    } catch(err) {
        // FIX 1: Catch CDN failures safely navigating appropriately natively
        window.location.href = 'login.html';
        return;
    }
    window.currentUserEmail = currentUserEmail;
    window.isAdmin = isAdmin;

    const { data, error } = await getSupabaseClient().from('app_state').select('*').eq('id', 1).single();
    if(data) {
        GlobalState.roster_employees = data.roster_employees || [];
        GlobalState.roster_leaves = data.roster_leaves || {};
        GlobalState.roster_holidays = data.roster_holidays || [];
        GlobalState.roster_history_map = data.roster_history_map || {};
        GlobalState.roster_history_queues_map = data.roster_history_queues_map || {};
        GlobalState.roster_rotational_queue = data.roster_rotational_queue || [];
    } else {
        console.error("Database payload failed:", error);
    }
    
    isSupabaseLoaded = true;
    
    // Auth Extenders
    if (Elements.sidebar) {
        const navLinks = document.querySelector('.nav-links');
        if (isAdmin && navLinks) {
            const wipeBtn = document.createElement('li');
            wipeBtn.innerHTML = `<button onclick="wipeDatabase()" class="nav-btn" style="color: #ef4444; border: 1px solid #ef4444; background: rgba(239,68,68,0.1); margin-top: 20px; width:100%; border-radius: 8px;">🚨 Wipe Cloud DB Data</button>`;
            navLinks.appendChild(wipeBtn);
        }
        if (navLinks) {
            const logoutBtn = document.createElement('li');
            logoutBtn.innerHTML = `<button onclick="logout()" class="nav-btn" style="color: var(--text-muted); border: 1px solid var(--border-color); margin-top: 10px; width:100%; border-radius: 8px;">🚪 Logout</button>`;
            navLinks.appendChild(logoutBtn);
        }
    }

    employees = Storage.get('roster_employees', []);
    leaves = Storage.get('roster_leaves', {}); 
    holidays = Storage.get('roster_holidays', []);
    
    init(); 
    
    getSupabaseClient().channel('custom-all-channel')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'app_state' }, (payload) => {
          let newObj = payload.new;
          GlobalState = {
              roster_employees: newObj.roster_employees || [],
              roster_leaves: newObj.roster_leaves || {},
              roster_holidays: newObj.roster_holidays || [],
              roster_history_map: newObj.roster_history_map || {},
              roster_history_queues_map: newObj.roster_history_queues_map || {},
              roster_rotational_queue: newObj.roster_rotational_queue || []
          };
          window.dispatchEvent(new Event('storage')); 
      })
      .subscribe();
}

let Elements = {};

window.wipeDatabase = async function() {
    if(!confirm("Are you sure? This absolutely clears Supabase Database storage payloads to 0 limits natively!")) return;
    const blankState = {
        roster_employees: [], roster_leaves: {}, roster_holidays: [],
        roster_history_map: {}, roster_history_queues_map: {}, roster_rotational_queue: []
    };
    await getSupabaseClient().from('app_state').update(blankState).eq('id', 1);
    showToast('Database wiped.', 'info');
    window.location.reload();
}

window.logout = async function() {
    // FIX 5: local admin flag execution erased
    await getSupabaseClient().auth.signOut();
    window.location.href = 'login.html';
}

let leaveDatePicker = null;
let holidayDatePicker = null;

function init() {
    if (Elements.sidebar) initSidebar();
    if (Elements.empCountSelect) initEmployeeSection();
    if (Elements.leaveEmpSelect) initLeaveSection();
    if (Elements.holidayDateInput) initHolidaySection();
    if (Elements.rosterMonth) initRosterSection();
}

window.addEventListener('storage', () => {
    employees = Storage.get('roster_employees', []);
    leaves = Storage.get('roster_leaves', {});
    holidays = Storage.get('roster_holidays', []);
    if (Elements.leaveEmpSelect) updateLeaveEmployeeDropdown();
    if (Elements.holidayList) renderHolidays();
});

function initSidebar() {
    const toggleSidebar = () => {
        const isOpen = Elements.sidebar.classList.toggle('open');
        Elements.overlay.classList.toggle('visible', isOpen);
    };
    Elements.openSidebarBtn.addEventListener('click', toggleSidebar);
    Elements.closeSidebarBtn.addEventListener('click', toggleSidebar);
    Elements.overlay.addEventListener('click', toggleSidebar);
}

function initEmployeeSection() {
    for(let i=1; i<=50; i++) {
        const opt = document.createElement('option');
        opt.value = i;
        opt.textContent = i;
        Elements.empCountSelect.appendChild(opt);
    }
    
    if (employees.length > 0) {
        Elements.empCountSelect.value = employees.length;
        renderEmployeeInputs(employees.length);
        employees.forEach((emp, idx) => {
            const nameInput = document.getElementById(`emp-name-${idx}`);
            const typeInput = document.getElementById(`emp-type-${idx}`);
            if (nameInput) nameInput.value = emp.name;
            if (typeInput) typeInput.value = emp.type;
        });
        Elements.saveEmpBtn.classList.remove('hidden');
    }

    Elements.empCountSelect.addEventListener('change', (e) => {
        const count = parseInt(e.target.value);
        if (count > 0) {
            Elements.saveEmpBtn.classList.remove('hidden');
            renderEmployeeInputs(count);
        } else {
            Elements.saveEmpBtn.classList.add('hidden');
            Elements.empList.innerHTML = '';
        }
    });

    Elements.saveEmpBtn.addEventListener('click', () => {
        const count = parseInt(Elements.empCountSelect.value);
        const newEmployees = [];
        for(let i=0; i<count; i++) {
            const name = document.getElementById(`emp-name-${i}`).value.trim();
            const type = document.getElementById(`emp-type-${i}`).value;
            if (name) {
                // FIX 7: Retain previously generated employee IDs preserving explicitly logic mappings permanently
                const existingEmp = employees.find((e, idx) => idx === i);
                const id = existingEmp?.id || `emp_${crypto.randomUUID()}`;
                newEmployees.push({ id, name, type });
            }
        }
        employees = newEmployees;
        Storage.set('roster_employees', employees);
        updateLeaveEmployeeDropdown();
        showToast('Employees saved!', 'success');
    });
}

function renderEmployeeInputs(count) {
    Elements.empList.innerHTML = '';
    for(let i=0; i<count; i++) {
        const row = document.createElement('div');
        row.className = 'employee-row';
        row.innerHTML = `
            <input type="text" id="emp-name-${i}" class="text-input" placeholder="Employee ${i+1} Name">
            <select id="emp-type-${i}" class="select-input" style="flex: 0.6">
                <option value="Rotational">Rotational</option>
                <option value="Constant">Constant</option>
            </select>
        `;
        Elements.empList.appendChild(row);
    }
}

function initLeaveSection() {
    leaveDatePicker = flatpickr(Elements.leaveDatesInput, { mode: "multiple", dateFormat: "Y-m-d" });
    updateLeaveEmployeeDropdown();

    Elements.leaveEmpSelect.addEventListener('change', (e) => {
        const empId = e.target.value;
        if (empId) {
            activeLeaveEmployee = empId;
            Elements.leavePickerContainer.classList.remove('hidden');
            leaveDatePicker.setDate(leaves[empId] || []);
        } else {
            activeLeaveEmployee = null;
            Elements.leavePickerContainer.classList.add('hidden');
        }
    });

    Elements.saveLeavesBtn.addEventListener('click', () => {
        if (!activeLeaveEmployee) return;
        leaves[activeLeaveEmployee] = leaveDatePicker.selectedDates.map(d => flatpickr.formatDate(d, "Y-m-d"));
        Storage.set('roster_leaves', leaves);
        showToast('Leaves saved!', 'success');
    });
}

function updateLeaveEmployeeDropdown() {
    if(!Elements.leaveEmpSelect) return;
    Elements.leaveEmpSelect.innerHTML = '<option value="">Select employee...</option>';
    employees.forEach(emp => {
        const opt = document.createElement('option');
        opt.value = emp.id;
        opt.textContent = `${emp.name} (${emp.type})`;
        Elements.leaveEmpSelect.appendChild(opt);
    });
}

function initHolidaySection() {
    holidayDatePicker = flatpickr(Elements.holidayDateInput, { dateFormat: "Y-m-d" });
    renderHolidays();

    Elements.addHolidayBtn.addEventListener('click', () => {
        const date = Elements.holidayDateInput.value;
        const name = Elements.holidayNameInput.value.trim();
        if (date && name) {
            holidays.push({ date, name, id: Date.now().toString() });
            Storage.set('roster_holidays', holidays);
            renderHolidays();
            Elements.holidayDateInput.value = '';
            Elements.holidayNameInput.value = '';
            holidayDatePicker.clear();
        } else {
            showToast('Please select both a date and a name for the holiday.', 'error');
        }
    });
}

function renderHolidays() {
    if(!Elements.holidayList) return;
    Elements.holidayList.innerHTML = '';
    const sorted = [...holidays].sort((a,b) => new Date(a.date) - new Date(b.date));
    sorted.forEach(h => {
        const li = document.createElement('li');
        li.innerHTML = `
            <div><span class="holiday-date-badge">${h.date}</span> - ${h.name}</div>
            <button class="btn-danger-text" onclick="deleteHoliday('${h.id}')">Delete</button>
        `;
        Elements.holidayList.appendChild(li);
    });
}

window.deleteHoliday = function(id) {
    holidays = holidays.filter(h => h.id !== id);
    Storage.set('roster_holidays', holidays);
    renderHolidays();
};

function initRosterSection() {
    const date = new Date();
    const currentMonth = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    Elements.rosterMonth.value = currentMonth;

    Elements.generateBtn.addEventListener('click', () => {
        const selectedMonth = Elements.rosterMonth.value;
        if (!selectedMonth) return showToast('Please select a month & year.', 'error');
        
        let fileInput = Elements.previousRosterInput;
        if (fileInput && fileInput.files.length > 0) {
            const file = fileInput.files[0];
            const reader = new FileReader();
            reader.onload = function(e) {
                const data = new Uint8Array(e.target.result);
                try {
                    const workbook = XLSX.read(data, {type: 'array'});
                    if (workbook.SheetNames.includes("System_Data")) {
                        const metaSheet = workbook.Sheets["System_Data"];
                        const metaRow = XLSX.utils.sheet_to_json(metaSheet, {header: 1});
                        const metaJson = JSON.parse(metaRow[1][0]);
                        if(metaJson.finalQueue) {
                            Storage.set('roster_rotational_queue', metaJson.finalQueue);
                            console.log("Successfully intercepted explicit offline tracker baseline.");
                        }
                    } else {
                        alert("Warning: Attached .xlsx does not contain valid System_Data tracking metadata. Falling back to native local cache baseline.");
                    }
                } catch(err) {
                    alert("Error parsing loaded file. Falling back to native local cache baseline.");
                }
                generateRoster(selectedMonth);
            };
            reader.readAsArrayBuffer(file);
        } else {
            generateRoster(selectedMonth);
        }
    });
    
    if (Elements.closeModalBtn) Elements.closeModalBtn.addEventListener('click', () => document.getElementById('roster-modal').classList.add('hidden'));
    if (Elements.cancelRosterBtn) Elements.cancelRosterBtn.addEventListener('click', () => document.getElementById('roster-modal').classList.add('hidden'));
    
    document.getElementById('email-roster')?.addEventListener('click', () => {
        let defaultEmail = window.currentUserEmail || 'admin-dashboard@system.local';
        let targetEmail = prompt(`Where should we send this?\nType '1' to use your login email (${defaultEmail})\nOR strictly type a custom email address specifically below:`);
        if (!targetEmail) return;
        if (targetEmail === '1' || targetEmail === '') targetEmail = defaultEmail;
        
        const getName = id => employees.find(e => e.id === id)?.name || id;
        
        let body = `Finalized Shift Roster for: ${currentPreviewState.monthStr}%0D%0A%0D%0A`;
        currentPreviewState.assignments.forEach((w, i) => {
            body += `*** WEEK ${i+1} ***%0D%0A`;
            body += `Shift A1: ${getName(w.A1)}%0D%0A`;
            body += `Shift A2: ${getName(w.A2)}%0D%0A`;
            body += `Shift B Rotational: ${getName(w.BRot)}%0D%0A`;
            body += `Shift C: ${getName(w.C)}%0D%0A%0D%0A`;
        });
        
        window.location.href = `mailto:${targetEmail}?subject=Shift Roster - ${currentPreviewState.monthStr}&body=${body}`;
        showToast(`Opening mail securely to: ${targetEmail}`, 'success');
    });

    if (Elements.completeRosterBtn) {
        Elements.completeRosterBtn.addEventListener('click', () => {
            document.getElementById('roster-modal').classList.add('hidden');
            exportExcelFromState();
        });
    }
    
    // FIX 6: Null-Guard to securely bypass null property issues flawlessly.
    if (Elements.swapThisWeekBtn) {
        Elements.swapThisWeekBtn.addEventListener('click', () => {
            document.getElementById('swap-modal').classList.add('hidden');
            confirmSwapScope('this_week');
        });
        Elements.swapUpcomingBtn.addEventListener('click', () => {
            document.getElementById('swap-modal').classList.add('hidden');
            confirmSwapScope('upcoming');
        });
        Elements.swapCancelBtn.addEventListener('click', () => {
            document.getElementById('swap-modal').classList.add('hidden');
            pendingDrop = null;
            renderModal(); 
        });
    }
}

// Global scope generators
const perms = [
    [0,1,2,3], [0,1,3,2], [0,2,1,3], [0,2,3,1], [0,3,1,2], [0,3,2,1],
    [1,0,2,3], [1,0,3,2], [1,2,0,3], [1,2,3,0], [1,3,0,2], [1,3,2,0],
    [2,0,1,3], [2,0,3,1], [2,1,0,3], [2,1,3,0], [2,3,0,1], [2,3,1,0],
    [3,0,1,2], [3,0,2,1], [3,1,0,2], [3,1,2,0], [3,2,0,1], [3,2,1,0]
];

function getMondayOfDate(dateObj) {
    let d = new Date(dateObj);
    let day = d.getDay();
    let diff = d.getDate() - day + (day === 0 ? -6 : 1);
    return new Date(d.setDate(diff));
}

function getWeekDatesFromMonday(mondayObj) {
    let arr = [];
    for(let i=0; i<7; i++) {
        let d = new Date(mondayObj);
        d.setDate(d.getDate() + i);
        arr.push(flatpickr.formatDate(d, "Y-m-d"));
    }
    return arr;
}

function isValidAssignmentDrag(a1, bRot, a2, c, wDates) {
    let numRot = employees.filter(e=>e.type==="Rotational").length;
    if (numRot < 4) return true; 
    const hasL = (id, dIdx) => id && leaves[id] && leaves[id].includes(wDates[dIdx]);
    if (c) { for(let i=0; i<=4; i++) if (hasL(c, i)) return false; }
    if (!a1 || hasL(a1, 0) || hasL(a1, 1)) return false; 
    if (!a2 || hasL(a2, 5) || hasL(a2, 6)) return false; 
    for(let i=2; i<=4; i++) {
        let a1Cover = a1 && !hasL(a1, i);
        let a2Cover = a2 && !hasL(a2, i);
        if (!a1Cover && !a2Cover) return false; 
    }
    return true;
}

function resolveQueueForWeek(q, weekDates) {
    if (q.length < 4) return true;
    for(let p of perms) {
        if (isValidAssignmentDrag(q[p[0]], q[p[1]], q[p[2]], q[p[3]], weekDates)) {
            let copy = [...q];
            q[0] = copy[p[0]]; q[1] = copy[p[1]]; q[2] = copy[p[2]]; q[3] = copy[p[3]];
            return true;
        }
    }
    if (q.length > 4) {
        let found = false;
        function searchCombinations(currentSubset, index) {
            if (found) return;
            if (currentSubset.length === 4) {
                for(let p of perms) {
                    if (isValidAssignmentDrag(currentSubset[p[0]], currentSubset[p[1]], currentSubset[p[2]], currentSubset[p[3]], weekDates)) {
                        found = true;
                        let newQueue = [currentSubset[p[0]], currentSubset[p[1]], currentSubset[p[2]], currentSubset[p[3]]];
                        for(let id of q) if (!newQueue.includes(id)) newQueue.push(id);
                        for(let i=0; i<newQueue.length; i++) q[i] = newQueue[i];
                    }
                }
                return;
            }
            if (index >= q.length) return;
            currentSubset.push(q[index]);
            searchCombinations(currentSubset, index + 1);
            currentSubset.pop();
            searchCombinations(currentSubset, index + 1);
        }
        searchCombinations([], 0);
        return found;
    }
    return false;
}

let currentPreviewState = null;
let pendingDrop = null;

function generateRoster(monthStr) {
    const [year, month] = monthStr.split('-').map(Number);
    const numDays = new Date(year, month, 0).getDate();
    let rotationals = employees.filter(e => e.type === "Rotational");
    if (rotationals.length === 0) return showToast('No rotational employees available.', 'error');
    
    let queueHistory = [];
    let weekDatesList = [];
    let currentMonday = getMondayOfDate(new Date(year, month - 1, 1));
    weekDatesList.push(getWeekDatesFromMonday(currentMonday));
    
    let totalWeeks = 1;
    for(let d = 2; d <= numDays; d++) {
        let dateObj = new Date(year, month - 1, d);
        if (dateObj.getDay() === 1) { 
            totalWeeks++;
            weekDatesList.push(getWeekDatesFromMonday(dateObj));
        }
    }
    
    let historyMap = Storage.get('roster_history_map', {});
    let assignments = [];
    
    if (historyMap[monthStr] && Array.isArray(historyMap[monthStr])) {
        assignments = JSON.parse(JSON.stringify(historyMap[monthStr]));
        let q = Storage.get('roster_rotational_queue', []);
        for(let w=0; w<totalWeeks; w++) {
            let row = assignments[w] || {};
            let base = [row.A1, row.BRot, row.A2, row.C].filter(Boolean);
            let pool = q.filter(id => !base.includes(id));
            queueHistory.push([...base, ...pool]);
        }
    } else {
        let queue = Storage.get('roster_rotational_queue', []);
        let currentRotIds = rotationals.map(e => e.id);
        queue = queue.filter(id => currentRotIds.includes(id));
        currentRotIds.forEach(id => { if (!queue.includes(id)) queue.push(id); });
        
        let unresolvedWeeks = [];
        for(let w = 0; w < totalWeeks; w++) {
            if (w > 0 && queue.length > 0) queue.unshift(queue.pop());
            let wDates = weekDatesList[w];
            let resolved = resolveQueueForWeek(queue, wDates);
            if (!resolved && queue.length >= 4) unresolvedWeeks.push(wDates[0]);
            
            assignments.push({
                A1: queue[0] || null, BRot: queue[1] || null, A2: queue[2] || null, C: queue[3] || null
            });
            queueHistory.push([...queue]);
        }
        if (unresolvedWeeks.length > 0) {
            showToast('Warning: Impossible to cover shifts fully. Resolving with gaps.', 'error');
        }
        Storage.set('roster_rotational_queue', queue);
    }
    
    currentPreviewState = { monthStr, year, month, numDays, weekDatesList, assignments, queueHistory };
    renderModal();
    document.getElementById('roster-modal').classList.remove('hidden');
}

function renderModal() {
    const container = document.getElementById('modal-weeks-container');
    container.innerHTML = '';
    let rotPool = employees.filter(e => e.type === "Rotational").map(e => e.id);
    const getName = (id) => employees.find(e => e.id === id)?.name || 'Unknown';
    const createChip = id => id ? `<div class="chip" data-id="${id}">${getName(id)}</div>` : '';
    
    currentPreviewState.assignments.forEach((weekObj, wIdx) => {
        let wDates = currentPreviewState.weekDatesList[wIdx];
        let usedIds = [weekObj.A1, weekObj.A2, weekObj.BRot, weekObj.C];
        let poolIds = rotPool.filter(id => !usedIds.includes(id));
        
        let board = document.createElement('div');
        board.className = 'week-board';
        board.innerHTML = `
            <h3>Week ${wIdx + 1} (${wDates[0]} to ${wDates[6]})</h3>
            <div class="shift-row">
                <div class="shift-label">Shift A1 (Mon-Fri)</div>
                <div class="shift-dropzone" data-week="${wIdx}" data-slot="A1">${createChip(weekObj.A1)}</div>
            </div>
            <div class="shift-row">
                <div class="shift-label">Shift A2 (Wed-Sun)</div>
                <div class="shift-dropzone" data-week="${wIdx}" data-slot="A2">${createChip(weekObj.A2)}</div>
            </div>
            <div class="shift-row">
                <div class="shift-label">Shift B Rot</div>
                <div class="shift-dropzone" data-week="${wIdx}" data-slot="BRot">${createChip(weekObj.BRot)}</div>
            </div>
            <div class="shift-row">
                <div class="shift-label">Shift C (Mon-Fri)</div>
                <div class="shift-dropzone" data-week="${wIdx}" data-slot="C">${createChip(weekObj.C)}</div>
            </div>
            <div class="shift-row">
                <div class="shift-label" style="color:var(--primary-color)">Unassigned Pool</div>
                <div class="shift-dropzone pool" data-week="${wIdx}" data-slot="Pool">${poolIds.map(createChip).join('')}</div>
            </div>
        `;
        container.appendChild(board);
        
        let zones = board.querySelectorAll('.shift-dropzone');
        zones.forEach(zone => {
            new Sortable(zone, {
                group: 'week_' + wIdx,
                animation: 150,
                onEnd: function(evt) { handleChipDrop(evt, wIdx, board); }
            });
        });
    });
}

function handleChipDrop(evt, wIdx, board) {
    const itemEl = evt.item;
    const fromZone = evt.from;
    const toZone = evt.to;
    if (fromZone === toZone) return;
    
    // Auto-swap behavior! Find the item that was originally in the slot and push it to the sender list
    if (!toZone.classList.contains('pool') && toZone.children.length > 1) {
        let displaced = Array.from(toZone.children).find(el => el !== itemEl);
        if (displaced) fromZone.appendChild(displaced);
    }
    
    const getZoneIds = (slot) => {
        let els = board.querySelector(`.shift-dropzone[data-slot="${slot}"]`).querySelectorAll('.chip');
        return Array.from(els).map(el => el.getAttribute('data-id'));
    };
    
    let wA1 = getZoneIds('A1');
    let wA2 = getZoneIds('A2');
    let wBRot = getZoneIds('BRot');
    let wC = getZoneIds('C');
    
    if (wA1.length > 1 || wA2.length > 1 || wBRot.length > 1 || wC.length > 1) {
        showToast('Only 1 person allowed per Assigned slot!', 'error');
        renderModal(); return;
    }
    
    let a1_id = wA1[0] || null;
    let b_id = wBRot[0] || null;
    let a2_id = wA2[0] || null;
    let c_id = wC[0] || null;
    
    let wDates = currentPreviewState.weekDatesList[wIdx];
    
    if (!isValidAssignmentDrag(a1_id, b_id, a2_id, c_id, wDates)) {
        alert("Business Rule Violation!\n- Shift C assigned person must NOT have any leaves.\n- Shift A must always have continuous active operational coverage.");
        renderModal(); return;
    }
    
    pendingDrop = {
        wIdx, 
        newState: { A1: a1_id, BRot: b_id, A2: a2_id, C: c_id }
    };
    
    document.getElementById('swap-modal').classList.remove('hidden');
}

function confirmSwapScope(scope) {
    if (!pendingDrop) return;
    
    let { wIdx, newState } = pendingDrop;
    currentPreviewState.assignments[wIdx] = newState;
    
    let baseQueue = [...currentPreviewState.queueHistory[wIdx]];
    let newQueue = [newState.A1, newState.BRot, newState.A2, newState.C].filter(Boolean);
    baseQueue.forEach(id => { if (!newQueue.includes(id)) newQueue.push(id); });
    
    currentPreviewState.queueHistory[wIdx] = [...newQueue];

    if (scope === 'upcoming') {
        for(let w = wIdx + 1; w < currentPreviewState.weekDatesList.length; w++) {
            if (newQueue.length > 0) newQueue.unshift(newQueue.pop());
            let wDates = currentPreviewState.weekDatesList[w];
            resolveQueueForWeek(newQueue, wDates);
            currentPreviewState.assignments[w] = {
                A1: newQueue[0] || null, BRot: newQueue[1] || null, A2: newQueue[2] || null, C: newQueue[3] || null
            };
            currentPreviewState.queueHistory[w] = [...newQueue];
        }
        Storage.set('roster_rotational_queue', newQueue); // Update baseline strictly
    }
    
    pendingDrop = null;
    renderModal();
}

function exportExcelFromState() {
    let { monthStr, year, month, numDays, assignments } = currentPreviewState;
    let historyMap = Storage.get('roster_history_map', {});
    historyMap[monthStr] = assignments;
    Storage.set('roster_history_map', historyMap);
    
    let queuesMap = Storage.get('roster_history_queues_map', {});
    let finalQueue = currentPreviewState.queueHistory[currentPreviewState.queueHistory.length - 1] || [];
    queuesMap[monthStr] = finalQueue;
    Storage.set('roster_history_queues_map', queuesMap);
    Storage.set('roster_rotational_queue', finalQueue); 
    
    let constants = employees.filter(e => e.type === "Constant");
    const B_Const = constants.length > 0 ? constants[0].id : null;
    const US_Gen = constants.length > 1 ? constants[1].id : (constants.length > 0 ? constants[0].id : null);
    
    const empMap = {};
    employees.forEach(e => empMap[e.id] = e.name);
    const getName = (id) => empMap[id] || 'Unassigned';
    
    let rowDates = ["IST Date / CST Shift →"];
    for(let d = 1; d <= numDays; d++) {
        let dateObj = new Date(year, month - 1, d);
        let dayName = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][dateObj.getDay()];
        rowDates.push(`${dayName} ${d}`);
    }
    
    let excelData = [rowDates];
    let rowA1 = ["Shift A – Person 1 (CST: 7:00 PM – 4:00 AM)"];
    let rowA2 = ["Shift A – Person 2 (CST: 7:00 PM – 4:00 AM)"];
    let rowBConst = ["Shift B – Constant (CST: 3:00 AM – 11:00 AM)"];
    let rowBRot = ["Shift B – Rotational (CST: 3:00 AM – 11:00 AM)"];
    let rowC = ["Shift C (CST: 10:00 AM – 8:00 PM)"];
    let rowUS = ["US General (CST: 8:00 AM – 5:00 PM)"];
    
    let cWeekIndex = 0;
    
    for(let d = 1; d <= numDays; d++) {
        let dateObj = new Date(year, month - 1, d);
        let dateStr = flatpickr.formatDate(dateObj, "Y-m-d"); 
        let dayOfWeek = dateObj.getDay(); 
        
        if (dayOfWeek === 1 && d > 1) cWeekIndex++;
        
        let isHoliday = holidays.find(h => h.date === dateStr);
        let holidayName = isHoliday ? isHoliday.name : null;
        
        const getCell = (empId, activeCondition = true, suffix = "") => {
            if (!empId) return "Unassigned";
            if (isHoliday) return `HOLIDAY\n(${holidayName})`;
            if (leaves[empId] && leaves[empId].includes(dateStr)) return "LEAVE";
            if (!activeCondition) return "OFF";
            return getName(empId) + suffix;
        };
        
        let rotIDs = assignments[cWeekIndex] || {};
        
        let a1_active = dayOfWeek >= 1 && dayOfWeek <= 5; 
        rowA1.push(getCell(rotIDs.A1, a1_active));
        
        let a2_active = dayOfWeek >= 3 || dayOfWeek === 0; 
        let a2_suffix = "";
        if (dayOfWeek === 6) a2_suffix = "\n(+ IST 5:30 PM - 1:30 AM)"; 
        if (dayOfWeek === 0) a2_suffix = "\n(+ IST 8:30 PM - 11:30 PM)";
        
        rowA2.push(getCell(rotIDs.A2, a2_active, a2_suffix));
        
        let b_active = dayOfWeek >= 1 && dayOfWeek <= 5;
        rowBConst.push(getCell(B_Const, b_active));
        rowBRot.push(getCell(rotIDs.BRot, b_active));
        
        let c_active = dayOfWeek >= 1 && dayOfWeek <= 5;
        rowC.push(getCell(rotIDs.C, c_active));
        
        let us_active = dayOfWeek >= 1 && dayOfWeek <= 5;
        rowUS.push(getCell(US_Gen, us_active));
    }
    
    excelData.push(rowA1, rowA2, rowBConst, rowBRot, rowC, rowUS);
    
    try {
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet(excelData);
        XLSX.utils.book_append_sheet(wb, ws, "Shift Roster");
        
        let finalQueue = currentPreviewState.queueHistory[currentPreviewState.queueHistory.length - 1] || [];
        let metadata = {
            system: "Rotational Continuity System Tracker",
            monthStr: currentPreviewState.monthStr,
            finalQueue: finalQueue
        };
        const ws_meta = XLSX.utils.aoa_to_sheet([["System Metadata - Do Not Edit"], [JSON.stringify(metadata)]]);
        XLSX.utils.book_append_sheet(wb, ws_meta, "System_Data");
        
        XLSX.writeFile(wb, `Shift_Roster_${monthStr}.xlsx`);
    } catch (e) {
        alert("Error generating Excel file. Ensure SheetJS is fully loaded.");
    }
}

document.addEventListener('DOMContentLoaded', () => {
    // FIX 3: Move Elements Object inside DOMContentLoaded preventing null errors on early execution!
    Elements = {
        sidebar: document.getElementById('sidebar'),
        overlay: document.getElementById('sidebar-overlay'),
        openSidebarBtn: document.getElementById('open-sidebar'),
        closeSidebarBtn: document.getElementById('close-sidebar'),
        empCountSelect: document.getElementById('employee-count'),
        empList: document.getElementById('employee-list'),
        saveEmpBtn: document.getElementById('save-employees'),
        leaveEmpSelect: document.getElementById('leave-employee-select'),
        leavePickerContainer: document.getElementById('leave-picker-container'),
        leaveDatesInput: document.getElementById('leave-dates'),
        saveLeavesBtn: document.getElementById('save-leaves'),
        holidayDateInput: document.getElementById('holiday-date'),
        holidayNameInput: document.getElementById('holiday-name'),
        addHolidayBtn: document.getElementById('add-holiday'),
        holidayList: document.getElementById('holiday-list'),
        rosterMonth: document.getElementById('roster-month'),
        generateBtn: document.getElementById('generate-roster'),
        closeModalBtn: document.getElementById('close-modal'),
        cancelRosterBtn: document.getElementById('cancel-roster'),
        completeRosterBtn: document.getElementById('complete-roster'),
        swapThisWeekBtn: document.getElementById('swap-this-week'),
        swapUpcomingBtn: document.getElementById('swap-upcoming'),
        swapCancelBtn: document.getElementById('swap-cancel'),
        previousRosterInput: document.getElementById('previous-roster-file')
    };
    initAppCore();
});
