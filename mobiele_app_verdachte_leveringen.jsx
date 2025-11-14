import React, {useState, useEffect, useRef} from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, Alert, FlatList, ActivityIndicator, Platform } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, onAuthStateChanged, signOut } from 'firebase/auth';
import { getFirestore, collection, addDoc, query, where, getDocs, onSnapshot, doc, updateDoc, setDoc } from 'firebase/firestore';
import { getMessaging, getToken, onMessage } from 'firebase/messaging';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as Notifications from 'expo-notifications';
import * as Permissions from 'expo-permissions';
import { BarCodeScanner } from 'expo-barcode-scanner';
import * as XLSX from 'xlsx';

/*
  COMPLETE Expo + Firebase sample app (single-file demo)

  Features included:
  - Firebase Auth (email/password)
  - User roles (manager, medewerker) stored in Firestore
  - Firestore backend for entries
  - QR scanning (uses Expo BarcodeScanner)
  - Dashboard with counts per department
  - Excel export (SheetJS + expo-file-system + sharing)
  - Push notifications (Expo Notifications) for 'Manco' entries

  IMPORTANT setup steps (you must perform):
  1) Create Firebase project, enable Authentication (Email/Password) and Firestore.
  2) Copy your Firebase config into the `firebaseConfig` object below.
  3) For push notifications: use Expo push notifications. Configure on Expo side for production as needed.
  4) Install dependencies: expo install expo-barcode-scanner expo-file-system expo-sharing expo-notifications react-native-gesture-handler react-native-reanimated @react-native-community/masked-view @react-navigation/native @react-navigation/stack firebase xlsx

  This single-file app is for demo & internal testing. For production split into modules and secure keys.
*/

// ---- FIREBASE CONFIG - REPLACE WITH YOUR PROJECT CONFIG ----
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID",
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const Stack = createStackNavigator();

// Departments list as supplied
const departments = [
  "Groenten","Fruit","Gesneden vers - koeling","Dagvers brood","Bake-off","Vers Vlees","Vis","Koeling",
  "Diepvries","Kassagroep","Koffie/Thee/Ontbijtgranen/Broodbeleg","Broodvervangers","Conserven/Olie/Vetten",
  "Gebak/Koek","Chocolade/Snoep","Cosmetica vrouw/Huishoudelijk","Cosmetica/Papierwaren","Zoutjes/Snacks",
  "Wijn","Pasta/Rijst/Wereldkeuken/soep/saus","Bier","Water/Limonade/Sappen","Houdbare Zuivel/Meel/Suiker",
  "Dierenvoeding","Wasmiddel/Reinigers","Tip-winkel","Nonfood winkel","Seizoen"
];

const causes = ["Manco", "Breuk", "Verkeerd artikel", "Fout aantal", "Te laat", "Kwaliteitsprobleem"];

// Small helper to format date
function todayDate(){
  const d = new Date();
  return d.toISOString();
}

// ---------- Authentication screens ----------
function LoginScreen({ navigation }){
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const login = async () => {
    setLoading(true);
    try{
      await signInWithEmailAndPassword(auth, email.trim(), password);
      // onAuthStateChanged handles navigation
    }catch(e){
      Alert.alert('Fout bij inloggen', e.message);
    }
    setLoading(false);
  }

  const register = async () => {
    setLoading(true);
    try{
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      // create user role doc (default medewerker)
      await setDoc(doc(db, 'users', cred.user.uid), { role: 'medewerker', email: email.trim() });
      Alert.alert('Aangemaakt', 'Account aangemaakt als medewerker. Vraag manager rol toe in Firestore als nodig.');
    }catch(e){
      Alert.alert('Fout bij registreren', e.message);
    }
    setLoading(false);
  }

  return (
    <View style={{flex:1, padding:20, justifyContent:'center'}}>
      <Text style={{fontSize:22, fontWeight:'bold', marginBottom:20}}>Inloggen</Text>
      <TextInput placeholder='Email' value={email} onChangeText={setEmail} autoCapitalize='none' style={{borderWidth:1, padding:10, marginBottom:10}} />
      <TextInput placeholder='Wachtwoord' value={password} onChangeText={setPassword} secureTextEntry style={{borderWidth:1, padding:10, marginBottom:10}} />
      <TouchableOpacity onPress={login} style={{backgroundColor:'black', padding:12, borderRadius:8}}>
        {loading? <ActivityIndicator color='white'/> : <Text style={{color:'white', textAlign:'center'}}>Login</Text>}
      </TouchableOpacity>
      <TouchableOpacity onPress={register} style={{marginTop:10}}>
        <Text style={{color:'blue'}}>Nieuw account aanmaken (medewerker)</Text>
      </TouchableOpacity>
    </View>
  );
}

// ---------- Main App ----------
function HomeScreen({ navigation }){
  const [user, setUser] = useState(null);
  const [role, setRole] = useState('medewerker');
  const [entries, setEntries] = useState([]);
  const [department, setDepartment] = useState(departments[0]);
  const [cause, setCause] = useState(causes[0]);
  const [desc, setDesc] = useState('');
  const [hasPermission, setHasPermission] = useState(null);
  const [scanMode, setScanMode] = useState(false);

  useEffect(()=>{
    const unsub = onAuthStateChanged(auth, async (u)=>{
      if(u){
        setUser(u);
        // fetch role
        const q = query(collection(db,'users'));
        // naive fetch to read role
        const snap = await getDocs(query(collection(db,'users'), where('email','==', u.email)));
        if(!snap.empty){
          const data = snap.docs[0].data();
          setRole(data.role || 'medewerker');
        }
      }else{
        navigation.replace('Login');
      }
    });
    return unsub;
  },[]);

  useEffect(()=>{
    // subscribe to entries collection
    const q = query(collection(db, 'entries'));
    const unsub = onSnapshot(q, (snapshot)=>{
      const arr = snapshot.docs.map(d=>({ id: d.id, ...d.data() }));
      setEntries(arr);
    });
    return unsub;
  },[]);

  useEffect(()=>{
    (async ()=>{
      const { status } = await BarCodeScanner.requestPermissionsAsync();
      setHasPermission(status === 'granted');
    })();
  },[]);

  const submit = async () =>{
    if(!desc){ Alert.alert('Vul omschrijving in'); return; }
    const payload = { date: todayDate(), department, cause, desc, reporter: auth.currentUser.uid };
    try{
      await addDoc(collection(db,'entries'), payload);
      setDesc('');
      // send local push notification if Manco
      if(cause === 'Manco'){
        await sendLocalNotification('Kritieke Manco', `${department} - ${desc}`);
      }
    }catch(e){ Alert.alert('Fout bij opslaan', e.message); }
  }

  const sendLocalNotification = async (title, body) =>{
    await Notifications.scheduleNotificationAsync({ content: { title, body }, trigger: null });
  }

  const signout = async () =>{ await signOut(auth); }

  const exportExcel = async () =>{
    // create worksheet from entries
    const ws = XLSX.utils.json_to_sheet(entries.map(e=>({ Datum: e.date, Afdeling: e.department, Oorzaak: e.cause, Omschrijving: e.desc || e.description || '' })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'VerdachteLeveringen');
    const wbout = XLSX.write(wb, { type:'base64', bookType:'xlsx' });
    const fname = FileSystem.documentDirectory + 'Verdachte_Leveringen.xlsx';
    await FileSystem.writeAsStringAsync(fname, wbout, { encoding: FileSystem.EncodingType.Base64 });
    await Sharing.shareAsync(fname);
  }

  const onBarCodeScanned = ({ type, data }) =>{
    // data could be an EAN code or product id
    // Pre-fill description with scanned code
    setScanMode(false);
    setDesc(prev => `Gescand artikel: ${data}`);
  }

  const countsByDepartment = departments.map(dep => ({
    department: dep,
    count: entries.filter(e => e.department === dep).length
  }));

  return (
    <ScrollView style={{padding:16}}>
      <Text style={{fontSize:20, fontWeight:'bold'}}>Verdachte Leveringen</Text>
      <Text style={{marginVertical:6}}>Ingelogd als: {auth.currentUser?.email} ({role})</Text>

      <Text style={{marginTop:10}}>Afdeling</Text>
      <ScrollView horizontal style={{maxHeight:40}}>
        {departments.map(d=> (
          <TouchableOpacity key={d} onPress={()=>setDepartment(d)} style={{padding:8, margin:4, backgroundColor: d===department? '#222':'#eee', borderRadius:8}}>
            <Text style={{color: d===department? 'white':'black'}}>{d}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <Text style={{marginTop:10}}>Oorzaak</Text>
      <ScrollView horizontal style={{maxHeight:40}}>
        {causes.map(c=> (
          <TouchableOpacity key={c} onPress={()=>setCause(c)} style={{padding:8, margin:4, backgroundColor: c===cause? '#222':'#eee', borderRadius:8}}>
            <Text style={{color: c===cause? 'white':'black'}}>{c}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <Text style={{marginTop:10}}>Omschrijving</Text>
      <TextInput value={desc} onChangeText={setDesc} placeholder='Beschrijf het probleem' multiline style={{borderWidth:1, padding:10, minHeight:80}} />

      <View style={{flexDirection:'row', marginTop:10}}>
        <TouchableOpacity onPress={submit} style={{backgroundColor:'black', padding:12, borderRadius:8, flex:1, marginRight:6}}><Text style={{color:'white', textAlign:'center'}}>Opslaan</Text></TouchableOpacity>
        <TouchableOpacity onPress={()=>setScanMode(true)} style={{backgroundColor:'#007bff', padding:12, borderRadius:8, flex:1, marginLeft:6}}><Text style={{color:'white', textAlign:'center'}}>Scan QR</Text></TouchableOpacity>
      </View>

      <View style={{flexDirection:'row', marginTop:10}}>
        <TouchableOpacity onPress={exportExcel} style={{backgroundColor:'#28a745', padding:12, borderRadius:8, flex:1, marginRight:6}}><Text style={{color:'white', textAlign:'center'}}>Export Excel</Text></TouchableOpacity>
        <TouchableOpacity onPress={signout} style={{backgroundColor:'#6c757d', padding:12, borderRadius:8, flex:1, marginLeft:6}}><Text style={{color:'white', textAlign:'center'}}>Uitloggen</Text></TouchableOpacity>
      </View>

      <Text style={{marginTop:20, fontSize:16, fontWeight:'bold'}}>Dashboard (aantal per afdeling)</Text>
      {countsByDepartment.map(c=> (
        <View key={c.department} style={{flexDirection:'row', justifyContent:'space-between', paddingVertical:6, borderBottomWidth:0.5}}>
          <Text>{c.department}</Text>
          <Text>{c.count}</Text>
        </View>
      ))}

      <Text style={{marginTop:20, fontSize:16, fontWeight:'bold'}}>Laatste meldingen</Text>
      {entries.slice().reverse().map(e=> (
        <View key={e.id} style={{padding:10, borderWidth:0.5, marginTop:6, borderRadius:6}}>
          <Text style={{fontWeight:'bold'}}>{e.department} • {e.cause === 'Manco' ? '⚠️ Manco' : e.cause}</Text>
          <Text>{e.desc || e.description}</Text>
          <Text style={{fontSize:11, color:'#666'}}>{new Date(e.date).toLocaleString()}</Text>
        </View>
      ))}

      {/* Barcode scanner modal */}
      {scanMode && hasPermission && (
        <View style={{position:'absolute', left:0, right:0, top:0, bottom:0, backgroundColor:'rgba(0,0,0,0.8)'}}>
          <BarCodeScanner onBarCodeScanned={onBarCodeScanned} style={{flex:1}} />
          <TouchableOpacity onPress={()=>setScanMode(false)} style={{position:'absolute', bottom:40, left:20, right:20, backgroundColor:'white', padding:14, borderRadius:8}}>
            <Text style={{textAlign:'center'}}>Sluit scanner</Text>
          </TouchableOpacity>
        </View>
      )}

    </ScrollView>
  );
}

export default function App(){
  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{headerShown:false}}>
        <Stack.Screen name="Home" component={HomeScreen} />
        <Stack.Screen name="Login" component={LoginScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

/*
  NOTES & NEXT STEPS

  - Firebase: add the correct config object. Create 'users' collection where managers have { role: 'manager' }.
  - For push notifications in production, integrate Expo push tokens and a small server to send pushes to manager devices.
  - The app stores entries in Firestore collection 'entries' with fields: date, department, cause, desc, reporter.
  - For QR scanning that maps to product names: implement a product lookup table in Firestore (EAN -> product meta) and when scanning, lookup and pre-fill department/product.
  - Authentication & roles: manager role can be set manually in Firestore or via a protected endpoint.

  If je wilt, werk ik dit uit naar een multi-file repo, inclusief:
   - Firebase rules
   - Separate components (Scanner, Dashboard, Auth)
   - CI/CD build en Play/App Store advies
*/
