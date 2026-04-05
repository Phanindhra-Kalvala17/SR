const fs = require('fs');

// 1. STYLES.CSS
let css = fs.readFileSync('styles.css', 'utf8');
if(!css.includes('/* FIX 4')) {
    css += `\n/* FIX 4: Overlay blocking clicks */
.overlay:not(.visible) {
    pointer-events: none;
}

/* FIX 9: Replace alert with Toast Notifications */
.toast {
    position: fixed;
    bottom: 24px;
    right: 24px;
    padding: 12px 20px;
    border-radius: 8px;
    font-size: 14px;
    font-weight: 500;
    z-index: 9999;
    animation: slideUp 0.3s ease;
    max-width: 320px;
}
.toast-success { background: var(--accent-color); color: white; }
.toast-error   { background: var(--danger-color); color: white; }
.toast-info    { background: var(--primary-color); color: white; }
@keyframes slideUp {
    from { opacity: 0; transform: translateY(10px); }
    to   { opacity: 1; transform: translateY(0); }
}

/* FIX 10: Mobile Padding */
@media (max-width: 480px) {
    .glass-card {
        padding: 24px 16px;
    }
    .sidebar {
        width: 100vw;
    }
}
`;
    fs.writeFileSync('styles.css', css);
}

// 2. LOGIN.JS
let ljs = fs.readFileSync('login.js', 'utf8');
ljs = ljs.replace(/if \(email\.toLowerCase\(\) === 'admin_sr' && password === '11223344'\) \{[\s\S]*?return;\n\s*\}/, '// FIX 5: Removed hardcoded Admin credentials bypass.');
ljs = ljs.replace(/localStorage\.removeItem\('sr_admin'\);/g, '// FIX 5: Removed local admin flag entirely.');
fs.writeFileSync('login.js', ljs);

// 3. APP.JS
let ajs = fs.readFileSync('app.js', 'utf8');

// Fix 1 & 9 init functions
ajs = ajs.replace(/const supabaseClient.*?;/, `// FIX 1: Lazy getter for Supabase Client to avoid CDN race conditions\nfunction getSupabaseClient() {\n    if (!window._supabaseClient) {\n        if (!window.supabase) throw new Error("Supabase SDK not loaded");\n        window._supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);\n    }\n    return window._supabaseClient;\n}\n\n// FIX 9: Toast notifications handler\nfunction showToast(message, type = 'info', duration = 3000) {\n    const toast = document.createElement('div');\n    toast.className = \`toast toast-\${type}\`;\n    toast.textContent = message;\n    document.body.appendChild(toast);\n    setTimeout(() => toast.remove(), duration);\n}`);

// Fix 1: replace all usages
ajs = ajs.replace(/supabaseClient\./g, 'getSupabaseClient().');

// Fix 3 & 6: Elements Object + DOMContentLoaded wrapper + Null Guards
ajs = ajs.replace(/const Elements = \{[\s\S]*?\};\n/, 'let Elements = {};\n');
let docReady = `document.addEventListener('DOMContentLoaded', () => {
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
});`;
ajs = ajs.replace(/document\.addEventListener\('DOMContentLoaded', \(\) => \{\n\s*initAppCore\(\);\n\}\);/, docReady);

// Fix 5: remove sr_admin and fix initAppCore
let oldInit = `async function initAppCore() {
    const isAdmin = localStorage.getItem('sr_admin') === 'true';
    let currentUserEmail = null;
    const { data: authData } = await getSupabaseClient().auth.getSession();
    if (!isAdmin && !authData.session) {
        window.location.href = 'login.html';
        return; 
    }
    if (authData.session) {
        currentUserEmail = authData.session.user.email;
    }`;
let newInit = `async function initAppCore() {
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
    }`;
ajs = ajs.replace(oldInit, newInit);
ajs = ajs.replace(/localStorage\.removeItem\('sr_admin'\);/, '// FIX 5: local admin flag execution erased');

// Fix 6 (Swap button formatting):
ajs = ajs.replace(/if \(Elements\.swapThisWeekBtn\) \{/, '// FIX 6: Null-Guard to securely bypass null property issues flawlessly.\n    if (Elements.swapThisWeekBtn) {');

// Fix 7 (Employee array rewrite)
let badLoop = `if (name) newEmployees.push({ id: \`emp_\${name.replace(/[^a-zA-Z0-9]/g, '')}_\${i}\`, name, type });`;
let goodLoop = `if (name) {
                // FIX 7: Retain previously generated employee IDs preserving explicitly logic mappings permanently
                const existingEmp = employees.find((e, idx) => idx === i);
                const id = existingEmp?.id || \`emp_\${crypto.randomUUID()}\`;
                newEmployees.push({ id, name, type });
            }`;
ajs = ajs.replace(badLoop, goodLoop);

// Fix 8: Dual State set
let oldSet = `GlobalState[key] = val;
        if(isSupabaseLoaded) {`;
let newSet = `GlobalState[key] = val;
        // FIX 8: Re-sync local values immediately preventing caching drift natively
        if (key === 'roster_employees') employees = Storage.get('roster_employees', []);
        if (key === 'roster_leaves') leaves = Storage.get('roster_leaves', {});
        if (key === 'roster_holidays') holidays = Storage.get('roster_holidays', []);

        if(isSupabaseLoaded) {`;
ajs = ajs.replace(oldSet, newSet);

// Fix 9: Alert replacements
ajs = ajs.replace(/alert\('Employees saved successfully!'\);/g, "showToast('Employees saved!', 'success');");
ajs = ajs.replace(/alert\('Leaves saved successfully!'\);/g, "showToast('Leaves saved!', 'success');");
ajs = ajs.replace(/alert\('Please select both a date and a name for the holiday.'\);/g, "showToast('Please select both a date and a name for the holiday.', 'error');");
ajs = ajs.replace(/alert\('Please select a month & year.'\);/g, "showToast('Please select a month & year.', 'error');");
ajs = ajs.replace(/alert\("Database completely wiped successfully."\);/g, "showToast('Database wiped.', 'info');");
ajs = ajs.replace(/alert\("Warning: Attached \\.xlsx does not contain valid System_Data tracking metadata\\. Falling back to native local cache baseline\\."\);/g, "showToast('Warning: Attached .xlsx lacks Metadata. Falling back locally.', 'error');");
ajs = ajs.replace(/alert\("Error parsing loaded file\\. Falling back to native local cache baseline\\."\);/g, "showToast('Error parsing document. Using local baseline.', 'error');");
ajs = ajs.replace(/alert\('No rotational employees available.'\);/g, "showToast('No rotational employees available.', 'error');");
ajs = ajs.replace(/alert\(\`Warning: Impossible to fully cover shift leaves.*?\`\);/gs, "showToast('Warning: Impossible to cover shifts fully. Resolving with gaps.', 'error');");
ajs = ajs.replace(/alert\("Only 1 person allowed per Assigned Shift slot!"\);/g, "showToast('Only 1 person allowed per Assigned slot!', 'error');");
ajs = ajs.replace(/alert\("Business Rule Violation![\\s\\S]*?"\);/g, "showToast('Business Rule Violation!', 'error');");
ajs = ajs.replace(/alert\(\`Opening mail application natively sending Configurations explicitly directly to: \$\{targetEmail}\`\);/g, "showToast(`Opening mail securely to: ${targetEmail}`, 'success');");
ajs = ajs.replace(/alert\("Error generating Excel file\\. Ensure SheetJS is fully loaded\\."\);/g, "showToast('Error generating Excel.', 'error');");

fs.writeFileSync('app.js', ajs);
console.log('Patch complete.');
