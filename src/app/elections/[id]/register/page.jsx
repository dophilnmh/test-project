'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Layout } from '@/components/layout/Layout';
import { ImageCropUploadField } from '@/components/ui/ImageCropUploadField';

const EMPTY_FORM = {
  fullName: '',
  photoUrl: '',
  logoUrl: '',
  slogan: '',
  branch: '',
};

export default function ElectionCandidateRegistrationPage() {
  const { id } = useParams();
  const [election, setElection] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [selectedPost, setSelectedPost] = useState(null);
  const [showPostPicker, setShowPostPicker] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState({ photoUrl: false, logoUrl: false });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const applicationReady =
    form.fullName.trim().length >= 2 &&
    Boolean(form.photoUrl && form.logoUrl && form.branch && selectedPost);

  useEffect(() => {
    const loadElection = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(
          `/api/elections/${id}/candidate-applications`,
          { cache: 'no-store' }
        );
        const data = await response.json();
        if (!response.ok || !data.success) {
          throw new Error(data.message || 'Unable to load election posts.');
        }
        setElection(data.election);
      } catch (loadError) {
        setError(loadError.message || 'Unable to load election posts.');
      } finally {
        setLoading(false);
      }
    };
    if (id) loadElection();
  }, [id]);

  const uploadImage = async (field, file) => {
    setError('');
    setUploading((previous) => ({ ...previous, [field]: true }));
    try {
      const body = new FormData();
      body.append('file', file);
      const response = await fetch('/api/uploads/nominee-photo', {
        method: 'POST',
        body,
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Unable to upload image.');
      }
      setForm((previous) => ({ ...previous, [field]: data.imageUrl }));
      return true;
    } catch (uploadError) {
      setError(uploadError.message || 'Image upload failed.');
      return false;
    } finally {
      setUploading((previous) => ({ ...previous, [field]: false }));
    }
  };

  const submitApplication = async () => {
    setSubmitting(true);
    setError('');
    setFeedback('');
    try {
      if (
        form.fullName.trim().length < 2 ||
        !form.photoUrl ||
        !form.logoUrl ||
        !form.branch ||
        !selectedPost
      ) {
        throw new Error('Complete all candidate details and select both images before confirming.');
      }

      const response = await fetch(
        `/api/elections/${id}/candidate-applications`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...form,
            fullName: form.fullName.trim(),
            postId: selectedPost._id,
          }),
        }
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Unable to submit candidate application.');
      }
      setFeedback(data.message || 'Candidate application submitted successfully.');
      setForm(EMPTY_FORM);
      setSelectedPost(null);
      setShowConfirmation(false);
    } catch (submitError) {
      setError(submitError.message || 'Unable to submit candidate application.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Layout>
      <section className="container mx-auto max-w-2xl px-4 py-14 md:py-20">
        <div className="rounded-2xl border border-border bg-card/85 p-6 md:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
            Election Candidate Registration
          </p>
          <h1 className="mt-2 text-3xl font-bold text-foreground">
            {election?.electionName || 'Candidate application'}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Complete your details, choose a configured post, and confirm your application.
          </p>

          {loading ? (
            <p className="mt-6 text-sm text-muted-foreground">Loading election posts…</p>
          ) : election ? (
            <div className="mt-6 space-y-5">
              <label className="block text-sm font-semibold text-foreground">
                Full Name
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={form.fullName}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      fullName: event.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-normal"
                />
              </label>

              <div>
                <ImageCropUploadField
                  label="Passport-size Photo"
                  helperText={uploading.photoUrl ? 'Uploading photo…' : 'Upload and crop your passport-size photo.'}
                  disabled={uploading.photoUrl || submitting}
                  onCroppedFile={(file) => uploadImage('photoUrl', file)}
                />
                {form.photoUrl ? (
                  <img
                    src={form.photoUrl}
                    alt="Candidate photo preview"
                    className="mt-2 h-16 w-16 rounded-full border border-border object-cover"
                  />
                ) : null}
              </div>

              <div>
                <ImageCropUploadField
                  label="Logo"
                  helperText={uploading.logoUrl ? 'Uploading logo…' : 'Upload and crop your campaign logo.'}
                  disabled={uploading.logoUrl || submitting}
                  onCroppedFile={(file) => uploadImage('logoUrl', file)}
                />
                {form.logoUrl ? (
                  <img
                    src={form.logoUrl}
                    alt="Candidate logo preview"
                    className="mt-2 h-16 w-16 rounded border border-border object-contain"
                  />
                ) : null}
              </div>

              <label className="block text-sm font-semibold text-foreground">
                Campaign Slogan
                <input
                  maxLength={240}
                  value={form.slogan}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      slogan: event.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-normal"
                  placeholder="Optional"
                />
              </label>

              <label className="block text-sm font-semibold text-foreground">
                Branch Applying From
                <select
                  required
                  value={form.branch}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      branch: event.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-normal"
                >
                  <option value="" disabled>Select branch</option>
                  {(election.branches || []).map((branch) => (
                    <option key={branch} value={branch}>{branch}</option>
                  ))}
                </select>
              </label>

              <div>
                <p className="text-sm font-semibold text-foreground">Post Contesting For</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {selectedPost?.name || 'No post selected'}
                </p>
                <button
                  type="button"
                  onClick={() => setShowPostPicker(true)}
                  disabled={!election.posts?.length || submitting}
                  className="mt-2 rounded-lg border border-border px-4 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-60"
                >
                  Apply Post
                </button>
              </div>

              {feedback ? <p role="status" className="text-sm text-emerald-700">{feedback}</p> : null}
              {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            </div>
          ) : (
            <p role="alert" className="mt-6 text-sm text-destructive">
              {error || 'This election registration link is unavailable.'}
            </p>
          )}
        </div>
      </section>

      {showPostPicker ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="candidate-post-picker-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-xl border border-border bg-card p-5 shadow-xl">
            <h2 id="candidate-post-picker-title" className="text-lg font-semibold">
              Select a post to apply for
            </h2>
            <div className="max-h-72 space-y-2 overflow-auto">
              {(election?.posts || []).map((post) => (
                <button
                  key={post._id}
                  type="button"
                  onClick={() => {
                    setSelectedPost(post);
                    setShowPostPicker(false);
                    setShowConfirmation(true);
                  }}
                  className="w-full rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-muted"
                >
                  {post.name}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowPostPicker(false)}
              className="rounded-lg border border-border px-3 py-2 text-sm"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {showConfirmation && selectedPost ? (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="candidate-confirmation-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-xl border border-border bg-card p-5 shadow-xl">
            <h2 id="candidate-confirmation-title" className="text-lg font-semibold">
              You are applying for {selectedPost.name}. Confirm that you want to contest for this post.
            </h2>
            {!applicationReady ? (
              <p className="text-sm text-muted-foreground">
                Complete your name, branch, photo, and logo before confirming.
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowConfirmation(false)}
                className="rounded-lg border border-border px-3 py-2 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  submitting ||
                  !applicationReady ||
                  Object.values(uploading).some(Boolean)
                }
                onClick={submitApplication}
                className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
              >
                {submitting ? 'Submitting…' : 'Confirm Application'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </Layout>
  );
}
