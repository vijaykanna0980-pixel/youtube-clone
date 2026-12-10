
import {
    createContext,
    useContext,
    useEffect,
    useState
} from "react";

import {
    onAuthStateChanged,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signOut,
    updateProfile
} from "firebase/auth";

import { auth } from "../services/firebase";

const AuthContext = createContext();

export function AuthProvider({ children }) {

    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    // Save user profile in backend
    const syncUserProfile = async (firebaseUser, name) => {

        const token = await firebaseUser.getIdToken();

        const response = await fetch(
            "http://localhost:5000/api/users/profile",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${token}`
                },
                body: JSON.stringify({
                    name: name || firebaseUser.displayName || "User",
                    profileImage: firebaseUser.photoURL || ""
                })
            }
        );

        if (!response.ok) {
            throw new Error("Could not save user profile");
        }

        return response.json();
    };

    // Check authentication status
    useEffect(() => {

        const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
            setUser(currentUser);
            setLoading(false);
        });

        return unsubscribe;

    }, []);

    // Register user
    const register = async (name, email, password) => {

        const result = await createUserWithEmailAndPassword(
            auth,
            email,
            password
        );

        await updateProfile(result.user, {
            displayName: name
        });

        await syncUserProfile(result.user, name);

        setUser(result.user);

        return result.user;
    };

    // Login user
    const login = async (email, password) => {

        const result = await signInWithEmailAndPassword(
            auth,
            email,
            password
        );

        await syncUserProfile(result.user);

        setUser(result.user);

        return result.user;
    };

    // Logout user
    const logout = async () => {
        await signOut(auth);
        setUser(null);
    };

    return (
        <AuthContext.Provider
            value={{
                user,
                loading,
                register,
                login,
                logout
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}

// Custom authentication hook
export const useAuth = () => useContext(AuthContext);
