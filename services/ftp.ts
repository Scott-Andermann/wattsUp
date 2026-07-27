import { updateUserProfile } from '@/services/firestore';
import { saveLocalFtp } from '@/services/storage';

/**
 * Persist a newly measured FTP locally and on the rider's Firebase profile.
 */
export async function saveFtpResult(ftp: number): Promise<void> {
  if (!Number.isFinite(ftp) || ftp <= 0) {
    throw new Error('FTP must be a positive number');
  }
  const testedAt = new Date().toISOString();
  await saveLocalFtp(ftp, testedAt);
  await updateUserProfile({ ftp, ftpTestCompletedAt: testedAt });
}
