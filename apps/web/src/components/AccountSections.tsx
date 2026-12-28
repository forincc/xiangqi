import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { UserProfile } from '@xq/core';
import { api, refreshMe, useAuth } from '../lib/api';
import { prepareAvatar } from '../lib/avatar';

/** 与 StarMath 齿轮图标风格一致的实心默认人形图标 */
export function DefaultUserIcon({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.2c0-3.7 3.36-6.2 7.5-6.2s7.5 2.5 7.5 6.2a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1z" />
    </svg>
  );
}

interface AccountSectionsProps {
  /** 是否在弹窗中展示（隐藏卡片内重复标题，交由弹窗标题栏显示） */
  inModal?: boolean;
  /** 弹窗中是否仍显示「账号安全」小标题（如「个人信息」弹窗内区分区块） */
  showSecurityTitle?: boolean;
  /** 认证模式变化回调（供弹窗同步标题） */
  onAuthModeChange?: (mode: 'login' | 'register' | 'reset') => void;
  /** 退出登录时的附加回调（例如同步清理最近对局） */
  onAfterLogout?: () => void;
}

export function useAccountAuth() {
  const { user, setAuth, updateProfile, logout } = useAuth();
  const registered = !!user && !user.guest;
  return { user, registered, setAuth, updateProfile, logout };
}

/** 账号卡片 + 登录/注册/找回密码 + 账号安全（含退出登录，供“我的”页面与独立弹窗共同复用） */
export function AccountSections({ inModal = false, showSecurityTitle = false, onAuthModeChange, onAfterLogout }: AccountSectionsProps) {
  const { user, registered, setAuth, updateProfile, logout } = useAccountAuth();
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regCode, setRegCode] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [regSendBusy, setRegSendBusy] = useState(false);
  const [regCooldown, setRegCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetSendBusy, setResetSendBusy] = useState(false);
  const [resetCooldown, setResetCooldown] = useState(0);

  const [securitySection, setSecuritySection] = useState<'name' | 'email' | 'password' | null>(null);
  const [securityError, setSecurityError] = useState<string | null>(null);
  const [securityNotice, setSecurityNotice] = useState<string | null>(null);
  const [securityBusy, setSecurityBusy] = useState(false);
  const [newName, setNewName] = useState('');
  const [bindEmail, setBindEmail] = useState('');
  const [bindCode, setBindCode] = useState('');
  const [bindSendBusy, setBindSendBusy] = useState(false);
  const [bindCooldown, setBindCooldown] = useState(0);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const logoutTitleId = useId();

  useEffect(() => {
    if (!logoutConfirmOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        setLogoutConfirmOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [logoutConfirmOpen]);

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const avatarInput = useRef<HTMLInputElement>(null);

  const totalGames = user?.games ?? 0;
  const winRate = totalGames ? Math.round(((user?.wins ?? 0) / totalGames) * 100) : 0;

  useEffect(() => {
    if (!registered || !user?.id) return;
    void refreshMe().catch(() => {});
  }, [registered, user?.id]);

  useEffect(() => {
    if (regCooldown <= 0) return;
    const timer = window.setTimeout(() => setRegCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [regCooldown]);

  useEffect(() => {
    if (resetCooldown <= 0) return;
    const timer = window.setTimeout(() => setResetCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resetCooldown]);

  useEffect(() => {
    if (bindCooldown <= 0) return;
    const timer = window.setTimeout(() => setBindCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [bindCooldown]);

  const changeAvatar = async (file: File) => {
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      const avatar = await prepareAvatar(file);
      const result = await api<{ user: UserProfile }>('/api/me/avatar', { method: 'PUT', body: { avatar } });
      updateProfile(result.user);
    } catch (err) {
      setAvatarError((err as Error).message);
    } finally {
      setAvatarBusy(false);
    }
  };

  const switchAuthMode = (next: 'login' | 'register' | 'reset') => {
    setMode(next);
    setError(null);
    setAuthNotice(null);
    onAuthModeChange?.(next);
  };

  const handleLogout = () => {
    setLogoutConfirmOpen(false);
    logout();
    setMode('login');
    onAuthModeChange?.('login');
    setPassword('');
    setError(null);
    setAuthNotice(null);
    setSecuritySection(null);
    setSecurityError(null);
    setSecurityNotice(null);
    onAfterLogout?.();
  };

  const sendRegisterCode = async () => {
    if (regSendBusy || regCooldown > 0) return;
    setError(null);
    setAuthNotice(null);
    if (!regEmail.trim()) {
      setError('请先输入邮箱地址');
      return;
    }
    setRegSendBusy(true);
    try {
      await api('/api/auth/register/code', { body: { email: regEmail.trim() } });
      setRegCooldown(60);
      setAuthNotice('验证码已发送至邮箱，10 分钟内有效');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRegSendBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setAuthNotice(null);
    if (mode === 'register') {
      if (password !== regConfirm) {
        setError('两次输入的密码不一致');
        return;
      }
      try {
        const r = await api<{ token: string; user: UserProfile }>('/api/auth/register', {
          body: { email: regEmail.trim(), code: regCode.trim(), name, password },
        });
        setAuth(r.token, r.user);
        setPassword('');
        setRegCode('');
        setRegConfirm('');
      } catch (err) {
        setError((err as Error).message);
      }
      return;
    }
    try {
      const r = await api<{ token: string; user: UserProfile }>('/api/auth/login', { body: { name, password } });
      setAuth(r.token, r.user);
      setPassword('');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const sendResetCode = async () => {
    if (resetSendBusy || resetCooldown > 0) return;
    setError(null);
    setAuthNotice(null);
    if (!resetEmail.trim()) {
      setError('请先输入绑定邮箱');
      return;
    }
    setResetSendBusy(true);
    try {
      await api('/api/auth/password/code', { body: { email: resetEmail.trim() } });
      setResetCooldown(60);
      setAuthNotice('验证码已发送至邮箱，10 分钟内有效');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setResetSendBusy(false);
    }
  };

  const submitResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setAuthNotice(null);
    if (resetPassword !== resetConfirm) {
      setError('两次输入的新密码不一致');
      return;
    }
    setResetBusy(true);
    try {
      const r = await api<{ ok: true; name: string }>('/api/auth/password/reset', {
        body: { email: resetEmail.trim(), code: resetCode.trim(), newPassword: resetPassword },
      });
      setMode('login');
      onAuthModeChange?.('login');
      setName(r.name);
      setPassword('');
      setResetCode('');
      setResetPassword('');
      setResetConfirm('');
      setAuthNotice('密码已重置，请使用新密码登录');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setResetBusy(false);
    }
  };

  const toggleSecuritySection = (section: 'name' | 'email' | 'password') => {
    setSecurityError(null);
    setSecurityNotice(null);
    if (securitySection === section) {
      setSecuritySection(null);
      return;
    }
    setSecuritySection(section);
    if (section === 'name') setNewName(user?.name ?? '');
    if (section === 'email') {
      setBindEmail('');
      setBindCode('');
    }
    if (section === 'password') {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    }
  };

  const submitChangeName = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecurityError(null);
    setSecurityNotice(null);
    setSecurityBusy(true);
    try {
      const r = await api<{ token: string; user: UserProfile }>('/api/me/name', {
        method: 'PUT',
        body: { name: newName.trim() },
      });
      setAuth(r.token, r.user);
      setSecuritySection(null);
      setSecurityNotice('用户名已修改');
    } catch (err) {
      setSecurityError((err as Error).message);
    } finally {
      setSecurityBusy(false);
    }
  };

  const sendBindCode = async () => {
    if (bindSendBusy || bindCooldown > 0) return;
    setSecurityError(null);
    setSecurityNotice(null);
    if (!bindEmail.trim()) {
      setSecurityError('请先输入邮箱地址');
      return;
    }
    setBindSendBusy(true);
    try {
      await api('/api/me/email/code', { body: { email: bindEmail.trim() } });
      setBindCooldown(60);
      setSecurityNotice('验证码已发送，请查收邮件（10 分钟内有效）');
    } catch (err) {
      setSecurityError((err as Error).message);
    } finally {
      setBindSendBusy(false);
    }
  };

  const submitBindEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecurityError(null);
    setSecurityNotice(null);
    setSecurityBusy(true);
    const hadEmail = !!user?.email;
    try {
      const r = await api<{ user: UserProfile }>('/api/me/email', {
        method: 'PUT',
        body: { email: bindEmail.trim(), code: bindCode.trim() },
      });
      updateProfile(r.user);
      setSecuritySection(null);
      setBindEmail('');
      setBindCode('');
      setSecurityNotice(hadEmail ? '绑定邮箱已更换' : '邮箱绑定成功');
    } catch (err) {
      setSecurityError((err as Error).message);
    } finally {
      setSecurityBusy(false);
    }
  };

  const submitChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecurityError(null);
    setSecurityNotice(null);
    if (newPassword !== confirmPassword) {
      setSecurityError('两次输入的新密码不一致');
      return;
    }
    setSecurityBusy(true);
    try {
      await api('/api/me/password', {
        method: 'PUT',
        body: { currentPassword, newPassword },
      });
      setSecuritySection(null);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSecurityNotice('登录密码已修改');
    } catch (err) {
      setSecurityError((err as Error).message);
    } finally {
      setSecurityBusy(false);
    }
  };

  return (
    <>
      {registered ? (
        <div className="card profile-account">
          <button
            type="button"
            className="profile-avatar"
            aria-label="更换头像"
            title="点击更换头像"
            disabled={avatarBusy}
            onClick={() => avatarInput.current?.click()}
          >
            {user?.avatar ? <img src={user.avatar} alt="我的头像" /> : <DefaultUserIcon size={34} />}
          </button>
          <input
            ref={avatarInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="选择头像图片"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void changeAvatar(file);
              event.target.value = '';
            }}
          />
          <div className="profile-account-header">
            <h3>{user!.name}</h3>
          </div>
          <p className="profile-account-stats">
            <span>等级分：<b>{user!.rating}</b></span>
            <span>对局：<b>{totalGames}</b></span>
            <span>胜率：<b>{winRate}%</b></span>
          </p>
          {avatarBusy && <div className="muted profile-avatar-status" role="status">正在保存头像…</div>}
          {avatarError && <div className="error profile-avatar-status" role="alert">{avatarError}</div>}
        </div>
      ) : (
        <div className="card">
          {!inModal && mode !== 'login' && <h3>{mode === 'register' ? '注册' : '找回密码'}</h3>}
          {user?.guest && mode !== 'reset' && <p className="muted">当前为游客「{user.name}」，注册后可参与排位并保存战绩。</p>}
          {mode === 'reset' ? (
            <form className="form auth-form" onSubmit={submitResetPassword}>
              <p className="muted" style={{ margin: 0 }}>输入账号绑定的邮箱，获取验证码后重置登录密码。</p>
              <div className="code-input-row">
                <input
                  type="email"
                  placeholder="绑定邮箱"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  autoComplete="email"
                />
                <button type="button" disabled={resetSendBusy || resetCooldown > 0} onClick={() => void sendResetCode()}>
                  {resetCooldown > 0 ? `${resetCooldown}s 后重试` : resetSendBusy ? '发送中…' : '发送验证码'}
                </button>
              </div>
              <input
                inputMode="numeric"
                maxLength={6}
                placeholder="6 位验证码"
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ''))}
                autoComplete="one-time-code"
              />
              <input
                placeholder="新密码（至少 6 位）"
                type="password"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                autoComplete="new-password"
              />
              <input
                placeholder="确认新密码"
                type="password"
                value={resetConfirm}
                onChange={(e) => setResetConfirm(e.target.value)}
                autoComplete="new-password"
              />
              {authNotice && <div className="notice-ok" role="status">{authNotice}</div>}
              {error && <div className="error" role="alert">{error}</div>}
              <div className="auth-actions">
                <button className="primary primary-full" type="submit" disabled={resetBusy}>
                  {resetBusy ? '提交中…' : '重置密码'}
                </button>
                <div className="row">
                  <button type="button" onClick={() => switchAuthMode('login')}>返回登录</button>
                </div>
              </div>
            </form>
          ) : mode === 'register' ? (
            <form className="form auth-form" onSubmit={submit}>
              <div className="code-input-row">
                <input
                  type="email"
                  placeholder="邮箱地址"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  autoComplete="email"
                />
                <button type="button" disabled={regSendBusy || regCooldown > 0} onClick={() => void sendRegisterCode()}>
                  {regCooldown > 0 ? `${regCooldown}s 后重试` : regSendBusy ? '发送中…' : '发送验证码'}
                </button>
              </div>
              <input
                inputMode="numeric"
                maxLength={6}
                placeholder="6 位验证码"
                value={regCode}
                onChange={(e) => setRegCode(e.target.value.replace(/\D/g, ''))}
                autoComplete="one-time-code"
              />
              <input
                placeholder="用户名（2–16 个字符）"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="username"
              />
              <input
                placeholder="密码（至少 6 位）"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
              />
              <input
                placeholder="确认密码"
                type="password"
                value={regConfirm}
                onChange={(e) => setRegConfirm(e.target.value)}
                autoComplete="new-password"
              />
              {authNotice && <div className="notice-ok" role="status">{authNotice}</div>}
              {error && <div className="error" role="alert">{error}</div>}
              <div className="auth-actions">
                <button className="primary primary-full" type="submit">注册</button>
                <div className="row">
                  <button type="button" onClick={() => switchAuthMode('login')}>已有账号？登录</button>
                </div>
              </div>
            </form>
          ) : (
            <form className="form auth-form" onSubmit={submit}>
              <input
                placeholder="用户名或绑定邮箱"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="username"
              />
              <input
                placeholder="密码（至少 6 位）"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
              {authNotice && <div className="notice-ok" role="status">{authNotice}</div>}
              {error && <div className="error" role="alert">{error}</div>}
              <div className="auth-actions">
                <button className="primary primary-full" type="submit">登录</button>
                <div className="row">
                  <button type="button" onClick={() => switchAuthMode('register')}>注册</button>
                  <button type="button" onClick={() => switchAuthMode('reset')}>忘记密码？</button>
                </div>
              </div>
            </form>
          )}
        </div>
      )}

      {registered && (
        <div className="card">
          {(!inModal || showSecurityTitle) && <h3>账号安全</h3>}
          {securityNotice && <div className="notice-ok security-feedback" role="status">{securityNotice}</div>}
          {securityError && <div className="error security-feedback" role="alert">{securityError}</div>}
          <div className="security-list">
            <div className="security-item">
              <div className="security-row">
                <div className="security-meta">
                  <span className="security-label">用户名</span>
                  <span className="security-value">{user!.name}</span>
                </div>
                <button type="button" onClick={() => toggleSecuritySection('name')}>
                  {securitySection === 'name' ? '取消' : '修改'}
                </button>
              </div>
              {securitySection === 'name' && (
                <form className="form security-form" onSubmit={submitChangeName}>
                  <input
                    placeholder="新用户名（2–16 个字符）"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    autoComplete="username"
                  />
                  <div className="row">
                    <button className="primary primary-md" type="submit" disabled={securityBusy}>
                      {securityBusy ? '保存中…' : '保存用户名'}
                    </button>
                  </div>
                </form>
              )}
            </div>

            <div className="security-item">
              <div className="security-row">
                <div className="security-meta">
                  <span className="security-label">绑定邮箱</span>
                  <span className={user?.email ? 'security-value' : 'muted'}>
                    {user?.email || '未绑定（绑定后可找回密码）'}
                  </span>
                </div>
                <button type="button" onClick={() => toggleSecuritySection('email')}>
                  {securitySection === 'email' ? '取消' : user?.email ? '更换' : '绑定'}
                </button>
              </div>
              {securitySection === 'email' && (
                <form className="form security-form" onSubmit={submitBindEmail}>
                  <div className="code-input-row">
                    <input
                      type="email"
                      placeholder="请输入邮箱地址"
                      value={bindEmail}
                      onChange={(e) => setBindEmail(e.target.value)}
                      autoComplete="email"
                    />
                    <button type="button" disabled={bindSendBusy || bindCooldown > 0} onClick={() => void sendBindCode()}>
                      {bindCooldown > 0 ? `${bindCooldown}s 后重试` : bindSendBusy ? '发送中…' : '发送验证码'}
                    </button>
                  </div>
                  <input
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="6 位验证码"
                    value={bindCode}
                    onChange={(e) => setBindCode(e.target.value.replace(/\D/g, ''))}
                    autoComplete="one-time-code"
                  />
                  <div className="row">
                    <button className="primary primary-md" type="submit" disabled={securityBusy}>
                      {securityBusy ? '保存中…' : user?.email ? '确认更换' : '确认绑定'}
                    </button>
                  </div>
                </form>
              )}
            </div>

            <div className="security-item">
              <div className="security-row">
                <div className="security-meta">
                  <span className="security-label">登录密码</span>
                  <span className="muted">已设置</span>
                </div>
                <button type="button" onClick={() => toggleSecuritySection('password')}>
                  {securitySection === 'password' ? '取消' : '修改'}
                </button>
              </div>
              {securitySection === 'password' && (
                <form className="form security-form" onSubmit={submitChangePassword}>
                  <input
                    type="password"
                    placeholder="当前密码"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    autoComplete="current-password"
                  />
                  <input
                    type="password"
                    placeholder="新密码（至少 6 位）"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                  />
                  <input
                    type="password"
                    placeholder="确认新密码"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                  />
                  <div className="row">
                    <button className="primary primary-md" type="submit" disabled={securityBusy}>
                      {securityBusy ? '保存中…' : '保存密码'}
                    </button>
                  </div>
                </form>
              )}
            </div>

            <button type="button" className="security-logout-btn" onClick={() => setLogoutConfirmOpen(true)}>
              退出登录
            </button>
          </div>
        </div>
      )}

      {logoutConfirmOpen &&
        createPortal(
          <div
            className="modal-mask logout-confirm-mask"
            role="dialog"
            aria-modal="true"
            aria-labelledby={logoutTitleId}
            onClick={(event) => {
              event.stopPropagation();
              setLogoutConfirmOpen(false);
            }}
          >
            <div className="modal logout-confirm-modal" onClick={(event) => event.stopPropagation()}>
              <h3 id={logoutTitleId}>退出登录</h3>
              <p>确定要退出当前账号吗？</p>
              <div className="logout-confirm-actions">
                <button type="button" className="primary" onClick={handleLogout}>
                  确定退出
                </button>
                <button type="button" onClick={() => setLogoutConfirmOpen(false)}>
                  取消
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
