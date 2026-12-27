package com.circleup.auth.service;

import org.springframework.stereotype.Component;

/**
 * Safe default when no external legal guardian verification provider is integrated.
 * Never fakes verification; explicitly reports unconfigured state.
 */
@Component
public class UnconfiguredGuardianIdentityProvider implements GuardianIdentityVerificationProvider {

	@Override
	public String providerName() {
		return "UNCONFIGURED";
	}

	@Override
	public boolean isConfigured() {
		return false;
	}
}
