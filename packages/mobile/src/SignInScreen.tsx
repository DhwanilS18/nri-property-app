import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { toE164 } from '@nri/shared';
import { getSupabase } from './supabase';

interface Props {
  appTitle: string;
  /** Extra sign-up data, e.g. { role: 'tenant' } for the tenant app. */
  signUpData?: Record<string, string>;
  /** A sample number in the format we expect. Owners live abroad; everyone else is in India. */
  examplePhone?: string;
}

/** Phone number, then a 6-digit code sent by SMS. */
export function SignInScreen({ appTitle, signUpData, examplePhone = '+91 90000 00000' }: Props) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendCode = async () => {
    const e164 = toE164(phone);
    if (!e164) {
      setError(`Enter your mobile number with its country code, for example ${examplePhone}.`);
      return;
    }
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().auth.signInWithOtp({
      phone: e164,
      options: { data: signUpData },
    });
    setBusy(false);
    if (err) setError(err.message);
    else setSentTo(e164);
  };

  const verify = async () => {
    if (!sentTo) return;
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().auth.verifyOtp({ phone: sentTo, token: code.trim(), type: 'sms' });
    setBusy(false);
    if (err) setError(err.message);
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{appTitle}</Text>
      {sentTo ? (
        <>
          <Text style={styles.label}>Enter the 6-digit code sent to {sentTo}</Text>
          <TextInput
            style={styles.input}
            value={code}
            onChangeText={setCode}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            maxLength={6}
          />
          <Button label="Sign in" onPress={verify} busy={busy} disabled={code.trim().length !== 6} />
          <Pressable onPress={() => setSentTo(null)}>
            <Text style={styles.link}>Use a different number</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={styles.label}>Your mobile number</Text>
          <TextInput
            style={styles.input}
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            autoComplete="tel"
            placeholder={examplePhone}
          />
          <Button label="Send code" onPress={sendCode} busy={busy} disabled={phone.trim() === ''} />
        </>
      )}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

function Button({ label, onPress, busy, disabled }: { label: string; onPress: () => void; busy: boolean; disabled: boolean }) {
  return (
    <Pressable
      style={[styles.button, (busy || disabled) && styles.buttonOff]}
      onPress={onPress}
      disabled={busy || disabled}
      accessibilityRole="button"
    >
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{label}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', padding: 24, gap: 12, backgroundColor: '#fff' },
  title: { fontSize: 28, fontWeight: '700', marginBottom: 16 },
  label: { fontSize: 15, color: '#333' },
  input: { borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 12, fontSize: 18 },
  button: { backgroundColor: '#1f5fbf', borderRadius: 8, padding: 14, alignItems: 'center' },
  buttonOff: { opacity: 0.5 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  link: { color: '#1f5fbf', textAlign: 'center', marginTop: 8 },
  error: { color: '#b00020' },
});
