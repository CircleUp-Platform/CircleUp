package com.circleup.chat.storage;

import io.minio.BucketExistsArgs;
import io.minio.CopyObjectArgs;
import io.minio.CopySource;
import io.minio.GetObjectArgs;
import io.minio.MakeBucketArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import io.minio.RemoveObjectArgs;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.InputStream;

/**
 * Private MinIO object storage adapter for chat attachments.
 * Objects are never exposed publicly; Chat Service streams bytes only after
 * verifying conversation membership or accepted friendship.
 */
@Component
public class MinioChatAttachmentStorage implements ChatAttachmentStorage {

	private static final Logger log = LoggerFactory.getLogger(MinioChatAttachmentStorage.class);

	private final String endpoint;
	private final String accessKey;
	private final String secretKey;
	private final String bucket;
	private volatile MinioClient client;

	public MinioChatAttachmentStorage(
			@Value("${circleup.chat.minio.endpoint:http://localhost:9000}") String endpoint,
			@Value("${circleup.chat.minio.access-key:}") String accessKey,
			@Value("${circleup.chat.minio.secret-key:}") String secretKey,
			@Value("${circleup.chat.minio.bucket:circleup-media}") String bucket
	) {
		this.endpoint = endpoint;
		this.accessKey = accessKey;
		this.secretKey = secretKey;
		this.bucket = bucket;
	}

	@Override
	public boolean isConfigured() {
		return endpoint != null && !endpoint.isBlank()
				&& accessKey != null && !accessKey.isBlank()
				&& secretKey != null && !secretKey.isBlank()
				&& bucket != null && !bucket.isBlank();
	}

	private MinioClient requireClient() {
		if (!isConfigured()) {
			throw new IllegalStateException("Chat attachment storage (MinIO) is not configured.");
		}
		MinioClient local = client;
		if (local == null) {
			synchronized (this) {
				local = client;
				if (local == null) {
					local = MinioClient.builder()
							.endpoint(endpoint)
							.credentials(accessKey, secretKey)
							.build();
					try {
						boolean exists = local.bucketExists(BucketExistsArgs.builder().bucket(bucket).build());
						if (!exists) {
							local.makeBucket(MakeBucketArgs.builder().bucket(bucket).build());
						}
					} catch (Exception ex) {
						log.warn("Unable to verify MinIO bucket '{}' ({})", bucket, ex.getClass().getSimpleName());
					}
					client = local;
				}
			}
		}
		return local;
	}

	@Override
	public void putObject(String objectKey, InputStream data, long sizeBytes, String contentType) {
		try {
			requireClient().putObject(
					PutObjectArgs.builder()
							.bucket(bucket)
							.object(objectKey)
							.stream(data, sizeBytes, -1)
							.contentType(contentType)
							.build()
			);
		} catch (Exception ex) {
			log.error("Failed to store chat attachment key={} ({})", objectKey, ex.getClass().getSimpleName());
			throw new RuntimeException("Failed to store attachment in object storage.", ex);
		}
	}

	@Override
	public InputStream getObject(String objectKey) {
		try {
			return requireClient().getObject(
					GetObjectArgs.builder()
							.bucket(bucket)
							.object(objectKey)
							.build()
			);
		} catch (Exception ex) {
			log.error("Failed to retrieve chat attachment key={} ({})", objectKey, ex.getClass().getSimpleName());
			throw new RuntimeException("Failed to retrieve attachment from object storage.", ex);
		}
	}

	@Override
	public void copyObject(String sourceObjectKey, String targetObjectKey) {
		try {
			requireClient().copyObject(
					CopyObjectArgs.builder()
							.bucket(bucket)
							.object(targetObjectKey)
							.source(CopySource.builder().bucket(bucket).object(sourceObjectKey).build())
							.build()
			);
		} catch (Exception ex) {
			log.error("Failed to copy chat attachment from={} to={} ({})",
					sourceObjectKey, targetObjectKey, ex.getClass().getSimpleName());
			throw new RuntimeException("Failed to copy attachment in object storage.", ex);
		}
	}

	@Override
	public void deleteObjectQuietly(String objectKey) {
		if (objectKey == null || objectKey.isBlank() || !isConfigured()) {
			return;
		}
		try {
			requireClient().removeObject(
					RemoveObjectArgs.builder()
							.bucket(bucket)
							.object(objectKey)
							.build()
			);
		} catch (Exception ex) {
			log.warn("Best-effort MinIO delete failed for key={} ({})", objectKey, ex.getClass().getSimpleName());
		}
	}
}
