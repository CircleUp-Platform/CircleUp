package com.circleup.chat.storage;

import java.io.InputStream;

public interface ChatAttachmentStorage {
	void putObject(String objectKey, InputStream data, long sizeBytes, String contentType);
	InputStream getObject(String objectKey);
	void copyObject(String sourceObjectKey, String targetObjectKey);
	void deleteObjectQuietly(String objectKey);
	boolean isConfigured();
}
