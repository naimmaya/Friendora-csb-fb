import {useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {AlertCircle, CheckCircle2, Loader2, Mail, Send} from 'lucide-react';

interface ContactFormCardProps {
  defaultName?: string;
  defaultEmail?: string;
  compact?: boolean;
  onSent?: () => void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function ContactFormCard({
  defaultName = '',
  defaultEmail = '',
  compact = false,
  onSent,
}: ContactFormCardProps) {
  const [name, setName] = useState(defaultName);
  const [email, setEmail] = useState(defaultEmail);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [sentMsg, setSentMsg] = useState<string | null>(null);

  useEffect(() => {
    if (defaultName && !name) setName(defaultName);
  }, [defaultName, name]);

  useEffect(() => {
    if (defaultEmail && !email) setEmail(defaultEmail);
  }, [defaultEmail, email]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (sending || cooldown > 0) return;

    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanSubject = subject.trim();
    const cleanMessage = message.trim();

    if (cleanName.length < 2 || cleanName.length > 80) {
      setError('Please enter your name (2–80 characters).');
      return;
    }
    if (!EMAIL_PATTERN.test(cleanEmail) || cleanEmail.length > 120) {
      setError('Please enter a valid email address.');
      return;
    }
    if (cleanMessage.length < 5 || cleanMessage.length > 2000) {
      setError('Please write a message (5–2000 characters).');
      return;
    }

    setError(null);
    setSentMsg(null);
    setSending(true);
    try {
      const resp = await fetch('/api/contact', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          subject: cleanSubject || 'Contact Form Message',
          message: cleanMessage,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {error?: string};
      if (!resp.ok) {
        throw new Error(data.error || 'Could not send message. Please try again.');
      }
      setSentMsg('Your message has been sent successfully! We will get back to you soon.');
      setSubject('');
      setMessage('');
      setCooldown(15);
      onSent?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send message. Please try again.');
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className={compact ? 'space-y-3' : 'space-y-4'}>
      {!compact && (
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#EFF6FF] dark:bg-[#1E3A8A]/30 text-[#1877F2] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
            <Mail className="w-5 h-5" />
          </span>
          <div>
            <h3 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
              Contact Us
            </h3>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Send us a message and our team will get back to you.
            </p>
          </div>
        </div>
      )}

      {sentMsg && (
        <div
          role="status"
          className="flex items-start gap-2.5 p-3 rounded-xl bg-[#ECFDF5] dark:bg-[#0F2E22] border border-[#A7F3D0] dark:border-[#166534] text-[#065F46] dark:text-[#A7F3D0] text-xs leading-relaxed"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#16A34A] dark:text-[#4ADE80]" />
          <span>{sentMsg}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FEF2F2] dark:bg-[#3B181A] border border-[#FECACA] dark:border-[#7F1D1D] text-[#B91C1C] dark:text-[#FCA5A5] text-xs leading-relaxed"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="contact-name"
            className="block text-xs font-semibold text-[#374151] dark:text-[#D1D5DB] mb-1"
          >
            Your Name
          </label>
          <input
            id="contact-name"
            name="from_name"
            type="text"
            required
            minLength={2}
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Full name"
            className="w-full h-10 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
          />
        </div>

        <div>
          <label
            htmlFor="contact-email"
            className="block text-xs font-semibold text-[#374151] dark:text-[#D1D5DB] mb-1"
          >
            Your Email
          </label>
          <input
            id="contact-email"
            name="from_email"
            type="email"
            required
            maxLength={120}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@gmail.com"
            className="w-full h-10 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
          />
        </div>
      </div>

      <div>
        <label
          htmlFor="contact-subject"
          className="block text-xs font-semibold text-[#374151] dark:text-[#D1D5DB] mb-1"
        >
          Subject
        </label>
        <input
          id="contact-subject"
          name="subject"
          type="text"
          maxLength={120}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="How can we help?"
          className="w-full h-10 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
        />
      </div>

      <div>
        <label
          htmlFor="contact-message"
          className="block text-xs font-semibold text-[#374151] dark:text-[#D1D5DB] mb-1"
        >
          Message
        </label>
        <textarea
          id="contact-message"
          name="message"
          required
          minLength={5}
          maxLength={2000}
          rows={compact ? 3 : 4}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Write your message here..."
          className="w-full px-3 py-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2] resize-none"
        />
      </div>

      <button
        type="submit"
        disabled={sending || cooldown > 0}
        className="w-full h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
      >
        {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        <span>
          {sending
            ? 'Sending...'
            : cooldown > 0
              ? `Sent · Wait ${cooldown}s`
              : 'Send Message'}
        </span>
      </button>
    </form>
  );
}
