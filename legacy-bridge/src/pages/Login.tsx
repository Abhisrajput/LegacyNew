import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Code2, LogIn, Loader2, KeyRound } from 'lucide-react';
import { useAuthStore } from '@/store/useAuthStore';
import { toast } from 'sonner';

const Login: React.FC = () => {
  const { signIn, requestPasswordReset, requestSignInOtp, verifySignInOtp } = useAuthStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [authMode, setAuthMode] = useState<'password' | 'otp'>('password');
  const [resetEmail, setResetEmail] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [otpEmail, setOtpEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpRequestLoading, setOtpRequestLoading] = useState(false);
  const [otpVerifyLoading, setOtpVerifyLoading] = useState(false);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await signIn(email, password);
    if (error) {
      toast.error('Sign in failed', { description: error });
    }
    setLoading(false);
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail.trim()) return;
    setResetLoading(true);
    const { error } = await requestPasswordReset(resetEmail.trim());
    if (error) {
      toast.error('Password reset failed', { description: error });
    } else {
      toast.success('Recovery started', { description: 'Set your new password on the next screen.' });
      setResetMode(false);
      setResetEmail('');
    }
    setResetLoading(false);
  };

  const handleRequestOtp = async (e?: React.FormEvent | React.MouseEvent) => {
    e?.preventDefault();
    if (!otpEmail.trim()) return;
    setOtpRequestLoading(true);
    const { error, debugCode } = await requestSignInOtp(otpEmail.trim());
    if (error) {
      toast.error('OTP request failed', { description: error });
      setOtpRequested(false);
    } else {
      setOtpRequested(true);
      toast.success('OTP sent', {
        description: debugCode
          ? `OTP sent. Local dev code: ${debugCode}`
          : 'OTP sent to your email.',
      });
    }
    setOtpRequestLoading(false);
  };

  const handleVerifyOtp = async (e?: React.FormEvent | React.MouseEvent) => {
    e?.preventDefault();
    if (!otpEmail.trim() || !otpCode.trim()) return;
    setOtpVerifyLoading(true);
    const { error } = await verifySignInOtp(otpEmail.trim(), otpCode.trim());
    if (error) {
      toast.error('OTP verification failed', { description: error });
    } else {
      toast.success('Signed in', { description: 'OTP verified successfully.' });
      setOtpCode('');
      setOtpRequested(false);
    }
    setOtpVerifyLoading(false);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center space-y-2">
          <div className="mx-auto h-12 w-12 rounded-lg bg-primary flex items-center justify-center mb-2">
            <Code2 className="h-7 w-7 text-primary-foreground" />
          </div>
          <CardTitle className="text-xl">LegacyMod Platform</CardTitle>
          <CardDescription>
            {resetMode ? 'Enter your email to receive a password reset link' : 'Sign in to manage modernization projects'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {resetMode ? (
            <form onSubmit={handleResetPassword} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="reset-email">Email</Label>
                <Input
                  id="reset-email"
                  type="email"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="you@company.com"
                  autoComplete="email"
                />
              </div>
              <Button type="submit" className="w-full" disabled={resetLoading || !resetEmail}>
                {resetLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <KeyRound className="h-4 w-4 mr-2" />}
                Send Reset Link
              </Button>
              <Button type="button" variant="ghost" className="w-full text-sm" onClick={() => setResetMode(false)}>
                Back to Sign In
              </Button>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant={authMode === 'password' ? 'default' : 'outline'}
                  onClick={() => setAuthMode('password')}
                >
                  Password
                </Button>
                <Button
                  type="button"
                  variant={authMode === 'otp' ? 'default' : 'outline'}
                  onClick={() => setAuthMode('otp')}
                >
                  OTP
                </Button>
              </div>

              {authMode === 'password' ? (
                <form onSubmit={handleSignIn} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="signin-email">Email</Label>
                    <Input
                      id="signin-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@company.com"
                      autoComplete="email"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="signin-password">Password</Label>
                    <Input
                      id="signin-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      autoComplete="current-password"
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={loading || !email || !password}>
                    {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <LogIn className="h-4 w-4 mr-2" />}
                    Sign In
                  </Button>
                </form>
              ) : (
                <form onSubmit={otpRequested ? handleVerifyOtp : handleRequestOtp} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="otp-email">Email</Label>
                    <Input
                      id="otp-email"
                      type="email"
                      value={otpEmail}
                      onChange={(e) => setOtpEmail(e.target.value)}
                      placeholder="you@company.com"
                      autoComplete="email"
                    />
                  </div>
                  {otpRequested && (
                    <div className="space-y-1.5">
                      <Label htmlFor="otp-code">OTP Code</Label>
                      <Input
                        id="otp-code"
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value)}
                        placeholder="6-digit code"
                        inputMode="numeric"
                        maxLength={6}
                      />
                    </div>
                  )}
                  {otpRequested ? (
                    <Button type="submit" className="w-full" disabled={otpVerifyLoading || !otpEmail || !otpCode}>
                      {otpVerifyLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <LogIn className="h-4 w-4 mr-2" />}
                      Verify OTP & Sign In
                    </Button>
                  ) : (
                    <Button type="submit" className="w-full" disabled={otpRequestLoading || !otpEmail}>
                      {otpRequestLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <KeyRound className="h-4 w-4 mr-2" />}
                      Send OTP
                    </Button>
                  )}
                  {otpRequested && (
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={otpRequestLoading || !otpEmail}
                      onClick={async (e) => {
                        await handleRequestOtp(e);
                      }}
                    >
                      Resend OTP
                    </Button>
                  )}
                </form>
              )}

              <button
                type="button"
                className="w-full text-sm text-muted-foreground hover:text-primary transition-colors"
                onClick={() => setResetMode(true)}
              >
                Forgot password?
              </button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default Login;
