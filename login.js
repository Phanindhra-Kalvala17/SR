const SUPABASE_URL = 'https://jfnwnnordjpkxokltjtp.supabase.co';
const SUPABASE_KEY = 'sb_publishable_WmctyGuoHF5xu7b4TzgqnQ_hbq2VD9D';
let supabaseClient = null;
let isLoginMode = true;

function initAuthPage() {
    try {
        if (window.supabase) {
            supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
        } else {
            console.warn("Supabase CDN failed to load properly on window.");
        }
    } catch (e) {
        console.error("Supabase Init Error:", e);
    }
    // FIX 5: Removed local admin flag entirely.
}

function toggleAuthMode() {
    isLoginMode = !isLoginMode;
    document.getElementById('auth-title').innerText = isLoginMode ? "Welcome Back" : "Create Account";
    document.getElementById('auth-desc').innerText = isLoginMode ? "Sign in to access your cloud roster bounds securely." : "Register natively utilizing explicit Supabase Auth integrations.";
    document.getElementById('auth-submit').innerText = isLoginMode ? "Login" : "Sign Up Securely";
    document.getElementById('auth-switch').innerText = isLoginMode ? "No account? Create one securely." : "Already have an account? Log in.";
    document.getElementById('auth-error').style.display = 'none';
}

async function handleAuthSubmit() {
    const authSubmit = document.getElementById('auth-submit');
    const authError = document.getElementById('auth-error');
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value.trim();

    if (!email || !password) {
        authError.innerText = "Please fill all fields.";
        authError.style.display = "block";
        return;
    }
    authError.style.display = 'none';
    authSubmit.innerText = "Processing...";

    // FIX 5: Removed hardcoded Admin credentials bypass.

    if (!supabaseClient) {
        authError.innerText = "Live Cloud connection unavailable. Please check your network context.";
        authError.style.display = "block";
        authSubmit.innerText = isLoginMode ? "Login" : "Sign Up Securely";
        return;
    }

    if (!isLoginMode) {
        const { error } = await supabaseClient.auth.signUp({ email, password });
        if (error) {
            authError.innerText = error.message;
            authError.style.display = "block";
        } else {
            alert("Registration successful! You are now logged natively into the platform.");
            window.location.href = 'index.html';
        }
    } else {
        const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
        if (error) {
            authError.innerText = error.message;
            authError.style.display = "block";
        } else {
            window.location.href = 'index.html';
        }
    }

    authSubmit.innerText = isLoginMode ? "Login" : "Sign Up Securely";
}

window.handleAuthSubmit = handleAuthSubmit;
window.toggleAuthMode = toggleAuthMode;

initAuthPage();

let submitBtn = document.getElementById('auth-submit');
if (submitBtn) {
    submitBtn.addEventListener('click', handleAuthSubmit);
}

let switchBtn = document.getElementById('auth-switch');
if (switchBtn) {
    switchBtn.addEventListener('click', toggleAuthMode);
}
